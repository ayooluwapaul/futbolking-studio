# Set up FutbolKing Studio

This is the long way round, written for someone who does not spend their day in a terminal. If the short way works, you only need the first section.

## On a Mac, from nothing

These are the only commands. They assume the project is on GitHub at `https://github.com/ayooluwapaul/futbolking-studio.git` and that Node.js 22 is installed from [https://nodejs.org](https://nodejs.org).

```bash
xcode-select --install
brew install ffmpeg espeak-ng
git clone https://github.com/ayooluwapaul/futbolking-studio.git
cd futbolking-studio
./studio.sh
```

Leave the window open and go to [http://127.0.0.1:4317](http://127.0.0.1:4317). If `brew` is not installed, install it from [https://brew.sh](https://brew.sh) first. `zip` is already on a Mac.

## 1. Start it on your computer

You need three things installed.

1. **Node.js 22 or newer.** Go to [https://nodejs.org](https://nodejs.org) and install the current version. On a Mac, the installer is a normal package. On Windows, the same. On a Linux machine, your software centre will have it, or you can use the packages from Node's own site.
2. **ffmpeg**, **espeak-ng**, **yt-dlp** and **zip**. ffmpeg and espeak make the narration and the illustrated opening. yt-dlp downloads online clips for the clips desk. zip builds the package.
   - Mac, if you use Homebrew: `brew install ffmpeg espeak-ng yt-dlp`
   - Windows: install ffmpeg from [https://ffmpeg.org](https://ffmpeg.org), and install eSpeak NG from its project page. The `zip` command is already there if you use the Ubuntu app, and on recent Windows you can turn on the built-in tar tools. If `zip` is missing, the package step will say so.
   - Ubuntu or Debian: `sudo apt install ffmpeg espeak-ng zip`

Then:

1. Unzip the project, or clone it, and open a terminal in that folder. On a Mac that is Terminal. On Windows it is PowerShell.
2. Run `./studio.sh` on a Mac or Linux. It installs packages when they are missing or the lockfile has changed. On Windows, run `npm install` once, then `npm run studio`.
3. Leave that window open. The studio is running only while it is open.
4. In the browser, go to [http://127.0.0.1:4317](http://127.0.0.1:4317).

You should see an empty rundown. **Find trending topics** opens a production. In mock mode the first gate is a labelled sample list, not a live search.

## 2. Take the demo through the gates

The demo is the Salah story: Liverpool wanted him in January 2014, Chelsea signed him, and on 22 June 2017 Roma announced the agreement with Liverpool. It is told in the shape of the channel's two films that actually travelled.

At each blue-gold gate you can:

- **Approve.** The next desk starts. On trend scout, pick one idea first. The score is an estimate. Approving writes that idea into the brief the research desk then deepens.
- **Request revision.** Write what you want changed. A blank box is not a revision.
- **Regenerate.** A fresh pass. The old version stays, so you can compare.
- **Send back.** Returns to an earlier stage. Everything that depended on it has to be approved again.
- **Pause.** You can come back tomorrow. Nothing is spent while you are away.
- **Cancel.** Stops the job. Files already made can still be downloaded.

You will be asked twelve times: trend scout, research, script, audio, storyboard, clips, thumbnail concepts, metadata, video, thumbnail, QA, and the final package. On the clips gate, approve or reject each clip before you approve the stage. The narration, the storyboard, and the thumbnail concepts can be waiting together. Clips start after the storyboard is approved. Use the row of stages across the top.

On the last gate, tick the sentence about publishing it yourself. There is no upload button. There will not be one.

The narration is a local British voice in mock mode. It is there so you can hear the pace. It is not the ElevenLabs voice. The pictures are original posters, not photographs of the player.

## 3. Turn on the paid tools, when you want them

1. Copy `.env.example` to a file named `.env.local` in the project folder.
2. Paste the keys for the desks you want live. Mock mode ignores them. A live job needs at least one language-model key. Each desk then asks for its own key when it runs, and the error names the variable.
   - `ANTHROPIC_API_KEY`, from [console.anthropic.com](https://console.anthropic.com/). Claude Fable 5.2 writes the research, the script, the storyboard, the thumbnail concepts and the metadata. Fable thinks before it writes, and that thinking shares the output budget. Script and research use effort `high` and the script is allowed 64000 tokens. Trends, storyboard, thumbnails, metadata and clips use effort `medium` and 32000 tokens. Accepted efforts are `low`, `medium`, `high`, `xhigh`, and `max`. Set `STUDIO_EFFORT_SCRIPT` or `STUDIO_ANTHROPIC_EFFORT`, and `STUDIO_SCRIPT_MAX_TOKENS`, if you need to change them.
   - `GEMINI_API_KEY`, from [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Gemini 4 Neon is the fact-check, on purpose a different lab from the writer. If you only have Anthropic, set `STUDIO_FACTCHECK_MODEL=claude-fable-5-2` and accept that the critic is the same family.
   - `EXA_API_KEY`, from [exa.ai](https://exa.ai/). This is the search that comes back with pages the research desk can cite. `TAVILY_API_KEY` from [tavily.com](https://tavily.com/) is used only when Exa is unset.
   - `ELEVENLABS_API_KEY`, from [elevenlabs.io](https://elevenlabs.io/). The model defaults to `eleven_v4`. Leave the voice id as the stock British voice, or pick another stock voice. Do not upload a recording of a real commentator. `ELEVENLABS_CALL_VOICE_ID` is an optional second stock voice for the short original call lines. The studio sends the house name list as a pronunciation dictionary. Pause marks become audio tags on v4. Unchanged chapters are cached in the job.
   - `OPENAI_API_KEY`, from [platform.openai.com/api-keys](https://platform.openai.com/api-keys), for GPT Image 2.6 Sunburst thumbnails. `FAL_KEY` from [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys) is the alternative, including Ideogram 4.6 if you set `STUDIO_IMAGE_MODEL=ideogram-4.6`.
   - `XAI_API_KEY`, from [console.x.ai](https://console.x.ai/), for two six-second Grok Imagine clips in a full live cut. Without it, the editor still cuts the film, from title cards and any Commons stills you approved, and says the video model was not called.
   - Music is not a key. Put tracks in `music/` (see `music/README.md`). If that folder is empty, a live full cut asks Openverse for an instrumental and caches it in `data/music-cache/`. Optional `OPENVERSE_CLIENT_ID` and `OPENVERSE_CLIENT_SECRET` raise the rate limit. Anonymous access works. Commons photos need no key. The studio only keeps CC0, public domain, CC BY, and CC BY-SA.
3. Set `STUDIO_MODE=live` in `.env.local` if new productions should open on the live providers. `./studio.sh` does not force mock over that file. Leave it unset, or set `mock`, and new productions stay local.
4. Stop the studio with Ctrl+C and start it again.
5. The home page lists the key names it can see, never the values, and the effective mode. **New production** opens on that mode. A job that was already mock stays mock. Open a live copy with **Start a live version of this brief**. A live job with no language-model key is refused, with a message that says what to set.

A local model works too. If Ollama is running, set `LLM_BASE_URL=http://127.0.0.1:11434/v1` and `STUDIO_LLM_MODEL` to the model you pulled. That path is the lower-cost option in [COSTS.md](COSTS.md).

## 4. Put it on a server

Any small Linux machine will do. The studio is one process and one folder of files.

1. Install Node.js 22, ffmpeg, espeak-ng and zip, as above.
2. Copy the project onto the machine.
3. In the project folder run `npm install`, then `npm run build`, then `npm start`.
4. The site is on port 4317. Put Nginx, or whatever you already use, in front of it if you want a normal web address and HTTPS.
5. Keep the `data` folder. That is the checkpoints and the media. Back it up. If you lose it, you lose the jobs, not the code.
6. To have it start after a reboot, ask the host's panel for a "process manager", or use systemd. A service file only needs one command: `npm start`, with the working directory set to the project. A person who manages the server can paste that. You should not need to write the unit file yourself the first time.

Docker, if you prefer one container:

```bash
docker build -t futbolking-studio .
docker run --name futbolking -p 4317:4317 -v futbolking-data:/app/data futbolking-studio
```

The volume is the memory. Do not throw it away between runs.

Keys, if you use them, are environment variables on the server, the same names as in `.env.example`. Do not commit them into the project.

## 5. If it will not start

- "Port in use" means something else is on 4317. Stop that, or run `npm run studio -- -p 4320` and open that port instead.
- A missing `espeak-ng` or `ffmpeg` shows up as a failed audio or video stage, with a Retry button once you install the tool.
- A live job that fails on the first stage is almost always a key, a model name, or a network block. The stage error is the provider's status, not a silent retry forever.
- Mock mode is the way to prove the gates work before any of that matters.
