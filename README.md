# FutbolKing Studio

A human-supervised production desk for the YouTube channel [FutbolKing](https://www.youtube.com/@FutbolKing08). One job number carries a film from research to a downloadable package. Four desks work the job: Scriptwriter and Research, Voice-over, Video Editor, and Thumbnail Designer. A person approves every gate. The studio never uploads to YouTube.

## Run it

```bash
./studio.sh
```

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
