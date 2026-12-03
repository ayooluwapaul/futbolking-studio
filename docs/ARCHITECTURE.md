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
research → topic → script
                      ├─ audio ─────────────┐
                      ├─ storyboard ────────┼→ video ─┐
                      └─ thumbnail concepts ┼→ thumbnail ┴→ metadata → qa → package
```

Metadata waits until the picture and the thumbnails are approved, so the titles describe the film you actually have.

| Stage | Desk | What it makes |
| --- | --- | --- |
| Research | Scriptwriter | Briefing, viral read, three topic shapes, sources |
| Topic | Scriptwriter | No model call. You pick the story |
| Script | Scriptwriter | 12–15 minute narration, cold open, sources |
| Audio | Voice-over | Full narration, aimed at 165–180 words a minute |
| Storyboard | Video editor | Shot list. Archive shots are marked uncleared |
| Thumbnail concepts | Thumbnail designer | Four posters, one figure, two or three words |
| Metadata | Scriptwriter | Titles, description, tags, chapters, publishing notes, licensing report |
| Video | Video editor | Illustrated opening plus the edit decision list and captions |
| Thumbnail | Thumbnail designer | Final posters |
| QA | Quality desk | House checks from the channel audit. Local, not a model |
| Final package | Studio desk | A zip. You download it. You upload it yourself, if you upload it |

## What each desk is allowed to use

All of these sit behind adapters in `src/studio/providers.ts` and `src/studio/media.ts`. Mock implementations are the default. Live calls happen only when the job was opened in live mode and the key is present.

| Desk | Quality-first tool | What the mock does | Live environment variables |
| --- | --- | --- | --- |
| Scriptwriter | Claude Opus 5.5 (`claude-opus-5-5`) | A researched Salah film, or a clearly labelled draft from your brief | `ANTHROPIC_API_KEY`, or `LLM_BASE_URL` for any OpenAI-compatible server, including a local one |
| Research search | Tavily, optional | The studio library. The briefing says it did not search the web | `TAVILY_API_KEY` |
| Voice-over | ElevenLabs quality model at $0.08 / 1,000 characters. Stock voice id `onwK4e9ZLuTAKqWW03F9` (Daniel) unless you set another stock voice. The reference is Jon Champion and Jim Beglin: pace and warmth, not a clone | `espeak-ng` voice `en-gb-x-rp`, pitch lowered, with a pronunciation guide for names. Not a clone | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL` |
| Thumbnails | A premium stills model, budgeted at $0.08 an image (Flux Pro via fal, or `gpt-image-1`) | An original poster painter. One geometric figure, not a photograph and not a likeness | `FAL_KEY` or `OPENAI_API_KEY` |
| Picture cut | ffmpeg on the same machine | The same ffmpeg. There is no honest video API for licensed football pictures | none |
| QA | Local rules | The same rules | none |

The voice prompt, in live mode, is a stock documentary voice. The adapter does not accept a cloned voice of a real commentator. The image prompt tells the model to draw an original figure and not a real player. Club crests and league marks are not drawn.

## How the desks talk

They do not talk to each other. They read the approved version of the stage they depend on, and they write a new version of their own. A revision of the script clears the approval on the narration, the storyboard, the thumbnails, the metadata, the cut, QA and the package. Those stages are made again only after the script is approved again, and each of them comes back to you. Old versions stay, so you can compare them. The cost of the old version stays in the ledger too.

## Memory

SQLite, in `data/studio.db`, holds one JSON checkpoint per job: versions, decisions, costs, events and notifications. Media files live under `data/jobs/<id>/`. The checkpoint revision is shown on the job. You can shut the laptop. The gate will be there when you come back, and the wait will not have spent anything.

## QA and automatic revision

Before a script is shown to you, the house checks run. If the narration is outside 12–15 minutes or has no cold open, the scriptwriter is asked to revise, up to twice. That is an automatic revision. It is written into the history as Studio QA, it spends a mock or live call, and it still stops at the human gate.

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
