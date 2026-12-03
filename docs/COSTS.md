# What a video costs

Prices below are published list prices as of 3 December 2026, except where a line says it is a working estimate. They are estimates, not invoices. Confirm them on the vendor's own page before you buy a plan. The figures are the same ones the ledger uses (`src/studio/pricing.ts`).

A FutbolKing film in this studio is about 2,200 spoken words, roughly 13 minutes at 172 words a minute, and about 12,000 to 14,000 characters of narration. Thumbnails are four concepts and four finals.

## Quality first

This is the stack the owner asked for: a frontier model for the writing, ElevenLabs for a deep British documentary voice that is inspired by that kind of delivery and is not a clone of a named broadcaster, and a strong stills model for the posters.

| Piece | Assumption | Estimate |
| --- | --- | --- |
| Research, Claude Fable 5.2 | 8,000 in / 3,000 out at $8 and $40 per million tokens | $0.18 |
| Exa search | one search, about a cent. Confirm Exa's current price | $0.01 |
| Script, one pass, Claude Fable 5.2 | 12,000 in / 5,000 out | $0.30 |
| Fact-check, Gemini 4 Neon | 10,000 in / 1,500 out at $3 and $15 per million | $0.05 |
| Storyboard, Claude Fable 5.2 | 8,000 in / 2,500 out | $0.16 |
| Thumbnail concepts, Claude Fable 5.2 | 5,000 in / 1,500 out, twice (concepts and finals) | $0.20 |
| Metadata, Claude Fable 5.2 | 7,000 in / 2,000 out | $0.14 |
| One script revision, writer and critic | similar to those two passes | $0.35 |
| Narration, Eleven v4 | 13,000 characters at $0.08 per 1,000. v3 and Multilingual v2 are the same rate | $1.04 |
| A second narration, if you send it back | the same again | $1.04 |
| Eight images, GPT Image 2.6 Sunburst | $0.20 each. Sunburst is token-billed, so this is a working estimate for a landscape poster, not a tariff | $1.60 |
| Two Grok Imagine clips | `grok-imagine-video-1.5`, 6 seconds, 1080p, at the published $0.25 a second | $3.00 |
| Picture cut | ffmpeg on your machine | $0 |
| QA | local house checks | $0 |
| **First clean pass** | the rows above, once, including the two clips | **about $6.70** |
| **First clean pass without Grok** | leave `XAI_API_KEY` unset. The cut is title cards | **about $3.70** |
| **A fussy film** | three script-and-critic passes, two narrations, two thumbnail rounds, four clips | **about $14** |

Fable is still cheap next to the pictures. The voice is about a dollar. The new line that moves is Grok, because 1080p is 25 cents a second and a clip is several seconds. Two clips are three dollars. A film of generated footage would be a different budget, and it would still not be licensed match action.

ElevenLabs bills the quality models (v4, v3 and Multilingual v2) at $0.08 per 1,000 characters. v4 is the default because it applies pronunciation-dictionary phonemes. v3 does too. Multilingual v2 does not.

The ledger in the app shows this quality-first estimate even in mock mode, and it shows $0 charged. Live mode shows the estimate from the tokens or characters the provider returned. It is still an estimate, not a bill.

## Lower cost, including open source

| Piece | Instead of | Cost |
| --- | --- | --- |
| Writing | A local model through Ollama, or any OpenAI-compatible server. Set `LLM_BASE_URL` | $0 of API, plus the electricity |
| Voice | The built-in espeak mock, or Piper if you point a future voice adapter at it. espeak is intelligible and a bit thin. It is not the ElevenLabs voice | $0 |
| Posters | The studio's own poster painter, which mock mode already uses | $0 |
| Picture cut | ffmpeg, same as the quality stack | $0 |
| **API total** | | **$0** |

You give up the voice, first. A documentary channel is mostly a voice. The posters are second: the painter makes a consistent original poster, not a photograph a viewer would mistake for a match still. The writing from a strong local model can be close enough to edit, which is what the gates are for.

A middle setting is Claude Opus 5.5 at $4 / $20 per million tokens for the writing desks, Gemini left on the critic, and the ElevenLabs voice unchanged. Set `STUDIO_LLM_MODEL=claude-opus-5-5`. The fact-check stays on Neon unless you also set `STUDIO_FACTCHECK_MODEL`. The dollar is still the narration, and the three dollars are still the clips.

## What is not in either column

Licensed match footage is not an API. A Premier League, Serie A or Champions League picture has a rights holder, and this studio cannot sell you that right. For some films that line will cost more than the entire model bill, or it will be impossible at a sensible price. The honest alternatives are in [AUTOMATION.md](AUTOMATION.md): publish the illustrated film the studio actually made, or cut in pictures you already have a licence for.

Human time is the other real cost. Eleven gates, read properly, is an evening, not a button.
