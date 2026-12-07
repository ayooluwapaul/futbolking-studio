# FutbolKing Studio

A human-supervised production desk for the YouTube channel [FutbolKing](https://www.youtube.com/@FutbolKing08). A production starts by finding what football is talking about, then you pick one idea. That idea becomes the brief. One job number carries the film from there to a downloadable package. The desks are Trend scout, Scriptwriter and Research, Voice-over, Video Editor, Clip sourcing, and Thumbnail Designer. A person approves every gate, including each sourced clip. The studio never uploads to YouTube. The viral score is an estimate, not a guarantee.

Live clip search uses a Pexels key and a Pixabay key. Online clips also need `yt-dlp` on the machine (`brew install yt-dlp` on a Mac). Mock mode uses placeholder clips and no keys.

## Run it

```bash
./studio.sh
```

`./studio.sh` runs `npm install` when `node_modules` is missing or `package-lock.json` has changed, and prints `Installing new packages…`. A pull that adds a dependency does not need a separate install. If a package is still missing, the studio says to run `npm install`.

Then open [http://127.0.0.1:4317](http://127.0.0.1:4317). The first launch starts a demo film about how Liverpool lost Mohamed Salah in 2014 and agreed to sign him in 2017. Mock mode needs no API keys. You can play the narration, watch the illustrated opening, and download the package.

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
