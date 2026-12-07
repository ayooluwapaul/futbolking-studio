# Architecture

FutbolKing Studio is one Next.js application. The desks, the gates and the files live in the same process as the website. A job can sit for days on a human decision without another model call, because the whole job is a checkpoint in SQLite.

## Why this orchestrator

The work waits on a person for longer than any model call takes. That rules out a workflow that only exists in memory.

Temporal would do the waiting properly, and it would also mean running a Temporal server and a worker beside the website. That is the wrong shape for a studio that has to start with one command on a laptop.

LangGraph's checkpointer is the right idea: a named graph, a stop before each human gate, and a row you can reload next week. Shipping the LangGraph runtime as well would put the channel's rules (what a revision invalidates, what silence is allowed to mean, what may never be uploaded) inside a framework that moves between versions. Those rules are the product, so they live in one file, `src/studio/studio.ts`, with the same guarantees:

- Every stage writes a checkpoint before it asks for approval.
- A tick while a gate is open does not call a provider and does not add a cost.
- Closing the process and opening it again reloads the same gate.
- If the process dies mid-call in live mode, the stage is marked failed and is not run again on its own. A second paid call needs a person to press Retry.
- In mock mode a restarted stage is run again, because nothing was charged.
- Approving, revising, regenerating or sending work back is an explicit action. There is no timeout, and there is no publish action at all.

## The graph

One job id. Stages run in this order. After the script is approved, four stages run together: narration, storyboard, thumbnail concepts and metadata. The picture cut waits for the narration and the storyboard. The final thumbnails wait for the concepts. QA waits for everything else. The package waits for QA.

```
trends → research → script
                      ├─ audio ─────────────┐
                      ├─ storyboard → clips ┼→ video ─┐
                      └─ thumbnail concepts ┼→ thumbnail ┴→ metadata → qa → package
```

Metadata waits until the picture and the thumbnails are approved, so the titles describe the film you actually have.

| Stage | Desk | What it makes |
| --- | --- | --- |
| Trend scout | Scriptwriter | Current football about big clubs, top nations, or major competitions, then 8–12 story ideas with an estimated viral score. A smaller club is offered only if you type it in Focus. You pick one, and that idea becomes the brief |
| Research | Scriptwriter | The chosen brief, deepened, with citations |
| Script | Scriptwriter | 12–15 minute narration, then a separate fact-check model before you see it |
| Audio | Voice-over | Full narration, aimed at 165–180 words a minute, names from a pronunciation dictionary |
| Storyboard | Video editor | Shot list from the editor's brief. Archive shots are marked uncleared |
| Clips | Video editor | Search queries per beat, stock and short online clips, a risk label, and a credits list. You approve each clip |
| Thumbnail concepts | Thumbnail designer | Four posters, one figure, two or three words, written by the thumbnail desk |
| Metadata | Scriptwriter | Titles, description, tags, chapters, publishing notes, licensing report |
| Video | Video editor | Illustrated opening, optional Grok Imagine b-roll, the edit decision list and captions |
| Thumbnail | Thumbnail designer | Final posters |
| QA | Quality desk | House checks from the channel audit. Local, not a model. The critic already ran on the script |
| Final package | Studio desk | A zip. You download it. You upload it yourself, if you upload it |

## What each desk is allowed to use

All of these sit behind adapters in `src/studio/providers.ts` and `src/studio/media.ts`. Mock implementations are the default. Live calls happen only when the job was opened in live mode and the key is present.

Each desk has its own brief in `src/studio/skills/`. The brief is read from disk when that desk runs. It is not one shared sentence.

| Desk | Quality-first tool | Why this one | What the mock does | Live environment variables |
| --- | --- | --- | --- | --- |
| Trend scout | Claude Fable 5.2, plus Exa, Grok on X, YouTube, Reddit, and Google Trends when it answers | The desk only keeps items inside the time window, and it drops any idea that cannot cite two of them | A labelled sample pack. No network call | `STUDIO_TRENDS_MODEL`, `EXA_API_KEY`, `XAI_API_KEY`, optional `YOUTUBE_API_KEY`, `TREND_WINDOW_HOURS` |
| Research | Claude Fable 5.2, plus Exa | Fable 5.2 is the highest supported research model on the December 2026 search boards and leads the AA-Omniscience index, which penalises a confident wrong answer. Exa returns the pages, so the pack can cite them | The studio library when the chosen idea is the sample Salah film. Otherwise a labelled draft of the brief you picked | `ANTHROPIC_API_KEY`, `STUDIO_RESEARCH_MODEL`, `EXA_API_KEY` (Tavily if Exa is unset) |
| Script | Claude Fable 5.2 | Same model, its own brief: cold open in the first 30 seconds, pattern interrupts, 165–180 wpm, no invented quotes | The Salah film, or a labelled draft from your brief | `STUDIO_SCRIPT_MODEL` |
| Fact-check | Gemini 4 Neon | A different lab from the writer. Neon leads the December 2026 search and deep-research boards, so it is the critic, not a second draft of the same voice | A labelled pass. No network call | `GEMINI_API_KEY`, `STUDIO_FACTCHECK_MODEL` |
| Voice-over | ElevenLabs `eleven_v4`, stock voice `onwK4e9ZLuTAKqWW03F9` | v4 is the current quality model and it honours alias and phoneme pronunciation dictionaries. Pauses are audio tags on v4, SSML breaks on older models. Call lines can use `ELEVENLABS_CALL_VOICE_ID`. Unchanged pieces stay in the job cache | `espeak-ng` voice `en-gb-x-rp`, pitch lowered, with the same name list. Markers are not spoken | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_CALL_VOICE_ID`, `ELEVENLABS_MODEL` |
| Storyboard | Claude Fable 5.2 | The shot list is a writing job with a rights grammar. The brief forbids crests and likenesses | The house shot list from the approved script | `STUDIO_STORYBOARD_MODEL` |
| Thumbnails | Concepts: Claude Fable 5.2. Pictures: GPT Image 2.6 Sunburst | Sunburst leads the Artificial Analysis text-to-image board (November 2026) and is in the top tier for rendering the two or three words. Ideogram 4.6 is the fallback when the poster is mostly type | An original poster painter. One geometric figure | `STUDIO_THUMBNAIL_MODEL`, `STUDIO_IMAGE_MODEL`, `OPENAI_API_KEY` or `FAL_KEY` |
| Metadata | Claude Fable 5.2 | Titles, description, tags and chapters, under the same naming rules. The licensing block is forced back to "footage not cleared" after the model replies | The house pack from the approved script | `STUDIO_METADATA_MODEL` |
| Picture cut | ffmpeg, plus Grok Imagine Video 1.5 for up to two 6-second clips | The video API is real: submit, poll, download. Clips max out at 15 seconds. It is not a match-footage engine. See the limits below | The same ffmpeg, cards only. Grok is not called | `XAI_API_KEY`, `XAI_VIDEO_MODEL` |
| QA | Local rules | The critic already ran. These checks are the channel audit, and they do not spend a token | The same rules | none |

`LLM_BASE_URL` sends every text desk to that server. Use it for a local model. It is the lower-cost path, not the quality path.

The voice adapter does not accept a cloned voice of a real commentator. Image prompts and Grok prompts tell the model to draw an original figure. Club crests and league marks are not drawn. Grok's own audio is stripped. The narration is the only voice.

## What Grok Imagine can and cannot do

The API is real as of December 2026. `POST https://api.x.ai/v1/videos/generations` with `grok-imagine-video-1.5` returns a request id. `GET /v1/videos/{request_id}` is polled until `done`, `failed`, or `expired`. A pending clip can take several minutes. The studio waits up to 10 minutes (`STUDIO_VIDEO_WAIT_SECONDS`), saves the request id as soon as it exists, and on Retry polls that same id instead of starting another generation. The file is a temporary URL, so the studio downloads it at once. Text-to-video makes a first frame and then moves it. Duration is 1 to 15 seconds. 1080p at 16:9 is the setting this desk uses. Two clips, six seconds each, run together.

It cannot make the film. A 13-minute narration is not one generation. It cannot clear Premier League, Serie A or Champions League pictures, and it must not be asked for a real player's face or a crest. A finished clip is an illustration that moves. The edit decision list says so. If the key is missing, or the job is mock, or the media mode is the fast test, the cut is title cards and the job says the model was not called. If a clip times out, expires, or fails, that slot stays a still and the Video gate says so. The rest of the cut is still made.

## How the desks talk

They do not talk to each other. They read the approved version of the stage they depend on, and they write a new version of their own. A revision of the script clears the approval on the narration, the storyboard, the thumbnails, the metadata, the cut, QA and the package. Those stages are made again only after the script is approved again, and each of them comes back to you. Old versions stay, so you can compare them. The cost of the old version stays in the ledger too.

## Memory

SQLite, in `data/studio.db`, holds one JSON checkpoint per job: versions, decisions, costs, events and notifications. Media files live under `data/jobs/<id>/`. The checkpoint revision is shown on the job. You can shut the laptop. The gate will be there when you come back, and the wait will not have spent anything.

## QA and automatic revision

Before a script is shown to you, the house checks run, and so does the fact-check model. If the narration is outside 12–15 minutes, has no cold open, or the critic marks a claim as a fail, the scriptwriter is asked to revise, up to twice. That is an automatic revision. It is written into the history as Studio QA, it spends a mock or live call, and it still stops at the human gate. The critic's findings are on the script, so you can read them before you approve.

The checks that come from the channel audit:

- One story, cold open inside the moment, not a hello.
- 12–15 minutes at 165–180 words a minute. The hits sat around 165–182. Later videos were rushed to 192–220.
- The recommended title names the player and the club, is spellchecked (British word list), and is not clickbait.
- Mohamed Salah is spelled that way. "Mohammed Salah" fails.
- Thumbnail overlay is two or three words, one subject.
- No broadcast audio, and no quotation written as if a real person said it.
- Sources travel with the script.
- Match footage is never marked cleared by the studio.

QA at the end repeats the checks across the approved pieces. A failed check cannot be approved with a click and nothing else. You either send the work back or you write an override of at least a sentence. A warning (for example "footage is not cleared") does not block you, and it does not hide.

## When something breaks

Provider calls are tried three times, with a short pause between them. The attempts are written on the job. After the third failure the stage stops, the earlier approvals stay, and you get a Retry button. Nothing downstream is invented to fill the gap.

Pause stops the next call. A call that has already started is allowed to finish, so you do not pay twice for it. Cancel stops the job and keeps the files. Restart makes one stage again and clears everything that depends on it.

## Where it runs

Development and the one-command studio use `next dev` on port 4317. Production is `npm run build` and `npm start` on the same port. ffmpeg, espeak-ng and zip need to be installed for mock media and for the package. See [SETUP.md](SETUP.md).
