# FutbolKing Studio

A human-supervised production desk for the YouTube channel [FutbolKing](https://www.youtube.com/@FutbolKing08). A production starts by finding what football is talking about, then you pick one idea. That idea becomes the brief. One job number carries the film from there to a downloadable package. The desks are Trend scout, Scriptwriter and Research, Voice-over, Video Editor, Clip sourcing, and Thumbnail Designer. A person approves every gate, including each sourced clip. The studio never uploads to YouTube. The viral score is an estimate, not a guarantee.

Live clip search uses a Pexels key and a Pixabay key. Online clips also need `yt-dlp` on the machine (`brew install yt-dlp` on a Mac). Mock mode uses placeholder clips and no keys.

The script can mark a breath, a pause, and a gap, and a few original call lines. Eleven v4 turns the marks into audio tags. Call lines use a more excited stock voice (`ELEVENLABS_CALL_VOICE_ID` if you set one). They are not quotes of a commentator. Unchanged chapters are cached so a revision does not spend the characters again.

Put licensed tracks in `music/`. See `music/README.md`. A full live cut uses those first and ducks them under the voice. If the folder is empty it asks Openverse for a CC0, public domain, CC BY, or CC BY-SA instrumental, caches it, and prints the attribution. The Video gate can ask for a different track. Neither path calls ElevenLabs.

Shots that need a real place can take a Wikimedia Commons photo, only when the licence is CC0, public domain, CC BY, or CC BY-SA. You approve or reject each one. The credit goes on screen and into the description. Crests, league logos, and agency sites are not used.

## Run it

```bash
./studio.sh
```

`./studio.sh` runs `npm install` when `node_modules` is missing or `package-lock.json` has changed, and prints `Installing new packages…`. A pull that adds a dependency does not need a separate install. If a package is still missing, the studio says to run `npm install`.

Then open [http://127.0.0.1:4317](http://127.0.0.1:4317). The first launch starts a demo film about how Liverpool lost Mohamed Salah in 2014 and agreed to sign him in 2017. Mock mode needs no API keys. You can play the narration and download the editor handoff pack. A person cuts the film. The studio does not auto-edit unless you turn on a rough preview.

## Editor handoff

The Video gate builds a folder, `data/jobs/<id>/handoff/v<n>/`, and a zip. It holds the narration as WAV and mp3, chapter times, a timed script, the shot list, approved photos, clips, music, thumbnails, captions, credits, and an editor brief. There is no NLE timeline. Download the zip, or open the folder on this machine. When the edit is finished, upload the mp4 on the same gate. QA and the package look for that file.

`STUDIO_ROUGH_PREVIEW=1` makes a local stills preview. Grok Imagine stays off unless `STUDIO_GROK_PREVIEW=1` as well. A plain Retry on Video does not call ElevenLabs or xAI.

## Read next

- [The channel audit the desks follow](docs/AUDIT.md)
- [Setup and deployment, for someone who does not write code](docs/SETUP.md)
- [How the studio is built](docs/ARCHITECTURE.md)
- [What a video costs](docs/COSTS.md)
- [What is automatic, what needs a paid tool, and what needs a person](docs/AUTOMATION.md)

## Tests

```bash
npm test
```
