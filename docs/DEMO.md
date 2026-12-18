# Demo video

**Rendered video:** [`docs/demo.mp4`](demo.mp4) — 1 min 40 s, 1920x1080, narrated with Mistral Voxtral TTS (`voxtral-mini-tts-3`, voice Sheila `voice_478`) through the local relay at port 5003, loudness-normalized, captions included as on-screen lower-thirds and in [`docs/demo.srt`](demo.srt). Thumbnail: [`docs/demo-thumbnail.jpg`](demo-thumbnail.jpg).

The video was assembled from eight rendered title cards over the real demo edition (`/tmp/dp-demo`), with actual CLI output for discovery, render, stock, and cron. To remake it, edit the narration in `docs/DEMO.md`, regenerate the Voxtral MP3s through the relay, render the cards with headless Chromium, and join with ffmpeg. No real family data appears; the page shown is the fictional Maplewood demo edition.

## Original recording script (target: ~90 seconds)

Keep it screen-capture only. Use the demo directory so no real family data appears.

## Before recording

```bash
cd projects/daily-paper
npm run build
rm -rf /tmp/dp-demo
node dist/cli-standalone.js demo --dir /tmp/dp-demo
open /tmp/dp-demo/editions/$(date +%F)/daily-paper-$(date +%F).png   # macOS; on Linux: xdg-open
```

On robert2 (Linux, snap Chromium) the command prints the PNG path. Have the PNG open at fit-to-window and `projects/daily-paper/README.md` open in another tab.

## Shots

1. **(0:00–0:08) The problem.** Say: "Every morning a family assembles the same picture from six apps. This plugin does it while you sleep." Show the finished front page, slowly scrolling from masthead to footer.
2. **(0:08–0:20) The five waves.** Show the README pipeline line and say: "Discovery, weather, calendar and lists, editorial, art, press — five scheduled waves. The facts come from plain code; the art wave can drive the local Krea 2 workflow itself, or fall back to a bundled stock library when no generator is available."
3. **(0:20–0:35) Discovery.** Run `node dist/cli-standalone.js discover --dir /tmp/dp-demo-demo --quick` (or point at the demo dir: `node dist/cli-standalone.js discover --dir /tmp/dp-demo --quick` — it reads the real environment read-only; fine for a demo, but the output is about the machine, not the family). Highlight: workspace resources, session topics, integration bullets, "sources written".
4. **(0:35–0:50) Year-round sections.** Zoom on the back page: To-Do, Holiday Planner, Shopping. Say: "These are data, not seasonal code. Any box, any month. Empty sections disappear."
5. **(0:50–1:05) Press.** Run:
   ```bash
   node dist/cli-standalone.js render --dir /tmp/dp-demo --json
   ```
   Show the JSON (pngPath, warnings empty, trimmedTo). Then re-open the PNG.
6. **(1:05–1:20) Plugin surface.** Show `openclaw.plugin.json` briefly and the tools list: discover, brief, save content, art, render, status. Show one stock fallback line: "50 holiday and seasonal illustrations are bundled, so a missing generator never leaves an empty hero." Show the printed cron specs (`node dist/cli-standalone.js cron --dir /tmp/dp-demo | head -5`) — "the installer prints the five jobs; it only registers with --register".
7. **(1:20–1:30) Close.** "Daily Paper: install, demo, install --register. The repo is linked below."

## Commands cheat sheet (for captions)

```bash
node dist/cli-standalone.js demo --dir /tmp/dp-demo
node dist/cli-standalone.js render --dir /tmp/dp-demo --json
node dist/cli-standalone.js cron --dir /tmp/dp-demo
```

## Things not to show

- Any real chat names, channel ids, or calendar events.
- `sources.json` generated from the real home workspace (delete `/tmp/dp-live` before recording; the demo's own `sources.json` is fictional).
- Live cron registration.
