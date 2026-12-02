# What a video costs

Prices below are published list prices as of 2 December 2026. They are estimates, not invoices. Confirm them on the vendor's own page before you buy a plan. The figures are the same ones the ledger uses (`src/studio/pricing.ts`).

A FutbolKing film in this studio is about 2,200 spoken words, roughly 13 minutes at 172 words a minute, and about 12,000 to 14,000 characters of narration. Thumbnails are four concepts and four finals.

## Quality first

This is the stack the owner asked for: a frontier model for the writing, ElevenLabs for a deep British documentary voice that is inspired by that kind of delivery and is not a clone of a named broadcaster, and a strong stills model for the posters.

| Piece | Assumption | Estimate |
| --- | --- | --- |
| Research, Claude Opus 5.5 | 6,500 in / 2,800 out at $4 and $20 per million tokens | $0.08 |
| Script, one pass | 9,000 in / 4,200 out | $0.12 |
| Metadata | 7,000 in / 1,800 out | $0.06 |
| One automatic or requested script revision | similar to the script pass | $0.11 |
| Narration, ElevenLabs quality model | 13,000 characters at $0.08 per 1,000 | $1.04 |
| A second narration, if you send it back | the same again | $1.04 |
| Eight images | $0.08 each, a budget rate for Flux Pro or a similar premium still | $0.64 |
| Picture cut | ffmpeg on your machine | $0 |
| QA | local house checks | $0 |
| **First clean pass** | research, script, metadata, one narration, eight images | **about $2** |
| **A fussy film** | three script passes, two narrations, two thumbnail rounds | **about $5 to $8** |

Opus is cheap on a script of this length because the script is a few thousand tokens, not a coding session. The voice is the line that moves. ElevenLabs bills the quality models (v3, v4 and Multilingual v2) at $0.08 per 1,000 characters, and they treat 1,000 characters as about a minute, which matches a 13-minute film at roughly a dollar.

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

A middle setting, if you want it later, is Claude Sonnet 5.5 at $2 / $10 per million tokens for the writing, and the ElevenLabs quality voice unchanged. The script passes fall to a few cents. The dollar is still the narration.

## What is not in either column

Licensed match footage is not an API. A Premier League, Serie A or Champions League picture has a rights holder, and this studio cannot sell you that right. For some films that line will cost more than the entire model bill, or it will be impossible at a sensible price. The honest alternatives are in [AUTOMATION.md](AUTOMATION.md): publish the illustrated film the studio actually made, or cut in pictures you already have a licence for.

Human time is the other real cost. Eleven gates, read properly, is an evening, not a button.
