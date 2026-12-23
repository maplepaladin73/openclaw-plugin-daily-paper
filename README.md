# Daily Paper

**An OpenClaw plugin that turns your agent into a family newspaper press.**

![A Daily Paper edition: masthead, illustrated hero lead, and a rail of the day's cards](docs/sample-cover.jpg)

Every morning while you sleep, OpenClaw discovers what it already knows about your household, gathers the day in a few scheduled waves, writes and illustrates a one-page newspaper, renders it to a PNG and a full-resolution PDF, and delivers it to your family chat.

It is built for a real problem: keeping a busy household informed without anyone having to assemble the picture themselves. Weather, the day's calendar and routines, the handful of stories that actually matter to this family, real outings, to-dos, holiday planning, and a shopping list — in one warm, readable page instead of six apps and a group chat.

```
discovery ──▶ wire ──▶ local ──▶ editorial ──▶ art ──▶ press ──▶ family chat
 (sources)   (weather) (calendar)  (content)   (images)  (PNG+PDF)
```

- **Plugin, not a prompt.** TypeScript tool plugin with six agent tools, a registered CLI (`openclaw daily-paper …`), a `/paper` chat command, tested wave logic, and a wave installer that registers the cron jobs with exact prompts and tool allowlists.
- **Year-round by design.** Nothing in the renderer or prompts assumes a holiday or season. Christmas, Hanukkah, a winter fair, a summer road trip, a tax deadline — it is all just calendar items, planner entries, and household profile.
- **Readable where it lands.** The press renders the page twice: a PNG for a quick look, and a full-resolution PDF that is delivered as a *document*. Chat channels downscale image attachments (OpenClaw caps outbound images at 2048px on the long side), which turns a tall front page into unreadable mush on a phone; the PDF keeps every pixel and prints at a comfortable ~8.5pt body size.
- **A page for the person reading it, not just the household.** Three optional sections turn the paper from a status board into something warmer: `together` (suggested family activities — *ideas, not appointments* — that may be real sourced local listings with a place and a named source, filtered by season and by when they close), `priming` ("Before You Go": each of today's appointments with what to have ready and the single first step, which is the shape OT guidance actually asks for), and `mindful` (a daily grounding sentence with attribution plus "time to exhale" and "time to smile"). All disappear when empty. The editorial prompt is explicit that the hero must never be a chore list, and content validation rejects a headline that opens with an instruction verb.
- **Two pages, and a readable one.** Two pages is the default (`render.pages: 1` gives one long sheet); the press splits at a page break into a front page (news) and a back page (run sheet, horizon, ideas, priming, sentence). A single tall sheet halved the type size; two shorter sheets roughly double it. The run sheet itself carries scheduled pause points and splits any free block over 90 minutes at hourly boundaries with a real 5-minute break — while an interrupted block stays whole and says how many appointments fall inside it, rather than inventing a schedule the calendar contradicts.
- **Honest-size sections.** The content schema lets the editorial wave drop any section it has no real material for. Empty outings disappear instead of leaving placeholder picks. Every story names its source.
- **Safe by default.** Discovery is read-only, runs locally, and never copies secrets. The public demo uses a fictional family and bundled sample art. The paper is built from your own files and tools unless you explicitly configure a delivery target or an LLM endpoint.
- **A real art desk, and a stock library.** The plugin can drive the same local ComfyUI pipeline the original paper uses — Krea 2 Turbo + Realism LoRAs, fixed 8-step workflow, ported house style suffixes, separate ink-on-cream doodle style, slot-specific sizes. If no local generator is available (or a slot fails), the press fills missing images from a bundled stock library of 50 holiday/seasonal/everyday Krea illustrations — Hanukkah, Shabbat, Christmas, Kwanzaa, New Year, spring, autumn, summer, winter and general — matched to the prompt, holiday, and season. Demo editions ship real Krea-generated illustrations so the mock page looks like the real thing.
- **Graceful failure.** Weather unavailable? The page still renders. No image generator? The stock library fills every slot. Calendar missing? Discovery says so before the first run. Chromium missing? You get a named blocker, not a silent empty file.

![The back page: run sheet, activity ideas, priming, and a sentence for today](docs/sample-back-page.png)

**Demo video (100 seconds, narrated):** [docs/demo.mp4](docs/demo.mp4) · [captions](docs/demo.srt)

[![Watch the demo](docs/demo-thumbnail.jpg)](docs/demo.mp4)

This project was built for the [OpenClaw Challenge: Round 2](https://dev.to/challenges/openclaw-2026-12-16) (**All I Want for Clawmas** track).

---

## What a morning looks like

| Time | Wave | What happens |
|---|---|---|
| 04:30 | `wire` | Weather for the household location (wttr.in, Open-Meteo fallback). |
| 05:25 | `local` | Calendar + routines + to-dos + holiday planner + shopping list → today's run sheet, horizon, and back-page boxes. |
| 05:40 | `editorial` | Agent reads the gathered files and the discovery map, optionally searches for a few relevant stories, and saves the day's structured content JSON. |
| 05:55 | `art` | Agent generates the hero illustration, optional thumbnails, outings art, and 1–4 margin doodles. Missing art is filled from the bundled stock library at press time. |
| 06:05 | `press` | Validate → HTML → PNG + PDF (headless Chromium) → deliver the PDF as a document through OpenClaw messaging. |

The exact times, timezone, title, edition line, location, delivery target, and whether art/outings/word-of-the-day sections appear are all in `paper.json`.

## Quick start

Requirements: OpenClaw ≥ 2026.5.17 (developed and validated against 2026.12.14), Node 24.22.1+ (or 26.12.1+), and Chrome/Chromium for the press wave.

Installation and use do not require `openclaw plugins validate`; that command only checks generated plugin metadata and needs a recent host SDK. See **Development** at the end if you want to run it.

```bash
# 1. Install the plugin from ClawHub (owner-scoped package name)
openclaw plugins install @maplepaladin73/openclaw-plugin-daily-paper --accept-capabilities

# ...or from a git checkout
git clone https://github.com/maplepaladin73/openclaw-plugin-daily-paper && cd openclaw-plugin-daily-paper
npm install && npm run build
openclaw plugins install path:.

# 2. See a full edition with mock data — no model, no network
openclaw daily-paper demo

# 3. Set up your own paper directory (creates paper.json and runs discovery once)
openclaw daily-paper install \
  --title "The Hollis Paper" \
  --edition "Maplewood Edition" \
  --location "Maplewood" \
  --timezone "America/Toronto" \
  --channel telegram --target "<chat id>"

# 4. Check that your real to-do list and calendar are picked up
openclaw daily-paper verify

# 5. Register the five morning cron waves
openclaw daily-paper install --register
```

`discover` can be re-run any time the household's sources change.

`demo` writes a self-contained edition under `./.daily-paper-demo/editions/<date>/daily-paper-<date>.png` and a full-resolution `daily-paper-<date>.pdf` beside it. The bundled family is fictional (Sam, Jordan, Bram, Lucy, and Pepper the rabbit); the bundled illustrations in `assets/sample/` were generated with the plugin’s own Krea 2 art backend and are part of the repo.

### Verify your setup (especially to-dos)

`verify` runs the same local gather the morning wave uses, against your real configured files, and prints what reached the page data: calendar events today and in the next 10 days, active to-do items, shopping items, holiday planner entries, routines, renderer, discovery map, and delivery. It exits non-zero on failures.

For an unambiguous end-to-end check, use a sentinel:

1. Add a distinctive item such as `Paper setup check 4F7K` to your to-do list (and, optionally, a calendar event today with the same text).
2. Run:

   ```bash
   openclaw daily-paper verify --sentinel "Paper setup check 4F7K" --strict
   ```

3. Confirm the `PASS Sentinel item` line names the source it came from (for example `to-do list`), then remove the test item.

If the sentinel is present in a source file but is not in the gathered data, `verify` explains why — for example, a to-do beyond the eight active items the paper prints, or a calendar event outside the today + 10-day horizon. `verify --json` returns the same result for scripts.

From a local checkout without installing the plugin:

```bash
npm install
npm run build
node dist/cli-standalone.js demo --dir /tmp/dp-demo
```

### Where things live

Default paper directory: `$DAILY_PAPER_DIR` or `~/.openclaw/daily-paper`. Agent-facing tools use this administrator-configured directory (set `DAILY_PAPER_DIR` in the Gateway environment for a custom location); they do not accept a model-supplied directory.

```
paper.json                 your configuration
sources.json               read-only discovery map (written by discover)
calendar.json | *.ics      optional calendar input (or use files.calendarCommand)
routines.json              optional weekly routine lines
todos.json                 optional to-do list
shopping.json              optional shopping list
holiday-planner.json       optional upcoming events + shopping notes
editions/<YYYY-MM-DD>/
  wire.json                weather + wire notes
  local.json               calendar, run sheet, horizon, lists
  content-<date>.json      the day's structured edition
  art/                     generated illustrations
  daily-paper-<date>.png   the rendered front page
latest.json                pointer to the most recent edition
```

## CLI

```text
openclaw daily-paper discover [--quick]        Scan environment, workspace, sessions, integrations → sources.json
openclaw daily-paper verify [--sentinel TEXT]  Check that real to-dos, calendar, lists, renderer, delivery are picked up
openclaw daily-paper install [--register]      Create paper.json, run discovery, optionally register cron waves
openclaw daily-paper wave <wire|local|editorial|art|press> [--date YYYY-MM-DD]
openclaw daily-paper content --date D --file f Validate + save an edition content JSON
openclaw daily-paper render [--date D] [--keep-html]
openclaw daily-paper status
openclaw daily-paper stock --list|--apply
openclaw daily-paper prompt <editorial|press>
openclaw daily-paper cron [--register]         Print (or register) the five cron wave specifications
openclaw daily-paper today
openclaw daily-paper demo
```

Common options: `--dir <path>`, `--json`, `--date YYYY-MM-DD`.

## Agent tools

Registered by the plugin and available to any OpenClaw agent:

- `daily_paper_discover` — read-only scan; writes `sources.json`; returns a human-readable map.
- `daily_paper_brief` — read-only brief inputs for the editorial wave (`sources.json`, `wire.json`, `local.json` and today's date); no generic filesystem or exec access.
- `daily_paper_save_content` — validate and save the structured edition content (used by the editorial and art waves).
- `daily_paper_art` — generate illustrations for an edition (ComfyUI Krea 2 backend when configured).
- `daily_paper_render` — validate, build HTML, render PNG; returns the PNG path.
- `daily_paper_status` — config, discovery state, latest edition.

Plus a chat command: `/paper` (status) and `/paper discover`.

## What discovery actually inspects

`sources.json` is deterministic, local, and read-only. It records:

- **Environment**: platform, arch, hostname, Node version, timezone, paper directory, workspace path, Chromium path, whether an OpenClaw config exists.
- **Workspace and memory**: which files exist (`USER.md`, `MEMORY.md`, `wiki/family.md`, `wiki/people`, `memory/`), how many memory days exist, a few recent memory topics, and a light profile parse (owner name and household lines) used only to make the editorial wave relevant.
- **Session history**: session store locations and file counts (including recent activity), plus up to five recent user-line topics from a small number of uncompressed recent sessions. Archived zstd sessions are not opened.
- **Integrations**: calendar sources (JSON, ICS, command), weather, web search provider (from OpenClaw config or a local SearXNG probe), image generation (ComfyUI probe; stock fallback otherwise), delivery channels and target, to-do and shopping files. khal is detected and reported, but is not read automatically — export an `.ics` or point `files.calendarCommand` at `khal`.
- **Recommendations**: which waves are ready and what still needs setup.

Secret-like keys are never copied; discovery does not read credentials. The map is written only inside your paper directory.

## Configuration

`paper.json` (created by `install`; edit freely):

```jsonc
{
  "title": "The Daily Paper",
  "edition": "Home Edition",
  "price": "Price: one cup of coffee",
  "timezone": "America/Toronto",
  "location": { "name": "Maplewood", "region": "ON", "lat": null, "lon": null },
  "extraLocations": [],
  "footer": "The Daily Paper · assembled by OpenClaw",
  "signoff": "…a brilliant day ahead.",
  "sections": { "outings": true, "doodles": true, "horizon": true, "word": true, "boxes": true,
                "together": true, "mindful": true, "priming": true },
  "schedule": {
    "wire": "30 4 * * *",
    "local": "25 5 * * *",
    "editorial": "40 5 * * *",
    "art": "55 5 * * *",
    "press": "5 6 * * *"
  },
  "delivery": { "channel": "", "target": "" },
  "render": { "chromiumPath": "", "width": 1400, "height": 5200, "trim": true, "pdf": true, "pages": 2 },
  "llm": { "baseUrl": "", "model": "", "apiKeyEnv": "" },
  "art": {
    "backend": "host",
    "comfyUrl": "http://127.0.0.1:8188",
    "workflowPath": "",
    "timeoutMs": 240000,
    "stockFallback": true,
    "styleSuffix": "…house style…",
    "doodleStyleSuffix": "…ink doodle style…",
    "sizes": { "hero": [1216, 640], "story": [512, 320], "outing": [512, 384], "doodle": [384, 384] }
  },
  "sources": "sources.json",
  "files": {
    "calendar": "calendar.json",
    "calendarCommand": "",
    "todos": "todos.json",
    "shopping": "shopping.json",
    "holidayPlanner": "holiday-planner.json",
    "routines": "routines.json"
  }
}
```

Notes:

- **Calendar**: point `files.calendar` at a JSON file (`[{ "date": "YYYY-MM-DD", "time": "HH:MM", "title": "…" }]` or `{ "events": [...] }`), an `.ics` file, or set `files.calendarCommand` to any command that prints lines. `calendarCommand` output is best-effort parsed as `YYYY-MM-DD HH:MM title`.
- **LLM (optional)**: by default the editorial wave runs as an OpenClaw agent turn (the installed cron prompt uses the agent's own model) and the art wave is a command. If you prefer a deterministic headless editorial call, set `llm.baseUrl` to an OpenAI-compatible `/v1` endpoint, `llm.model`, and `llm.apiKeyEnv` (the name of the env var holding the key). `openclaw daily-paper wave editorial` will then call it directly.
- **Art**: `art.backend` picks how illustrations are made:
  - `host` (default) — no generation; the press wave uses bundled stock art (or your own pre-generated files under `editions/<date>/art/`).
  - `comfy` — the art wave is a deterministic command wave that posts `art_prompts` to a local ComfyUI Krea 2 Turbo + Realism workflow (same approach as the original home paper), saves PNGs under `editions/<date>/art/`, and updates the content JSON. No Python dependency; the workflow graph is patched by node lookup. `workflowPath` defaults to `KREA2_WORKFLOW`, then `~/.openclaw/workspace/comfyui/api/krea2_textfusion_realism_openwebui.json`.
  - `auto` — try ComfyUI, otherwise fall back to the stock library.
  - `none` — skip art.
  In every case, if no image is produced the renderer uses the bundled hero and text-only stories.
  Missing slots (or all art when `backend` is `host` and no generator is connected) are filled at press time from `assets/stock/` unless `art.stockFallback` is `false`. List the library with `openclaw daily-paper stock --list` or apply it to an edition with `openclaw daily-paper stock --apply --dir <dir>`.
- **Paper directory**: `$DAILY_PAPER_DIR` wins, then `plugins.entries.daily-paper.config.defaultDir`, then `~/.openclaw/daily-paper`. The agent tools never accept a model-supplied directory.
- **House style**: `styleSuffix` and `doodleStyleSuffix` are appended to every prompt (`src/style.ts` holds the defaults). The defaults are the paper's DNA: vintage newspaper illustration, warm muted palette, clean shapes, richly detailed scene, expressive light and atmosphere, painted brush texture, layered depth, no signature, no text; doodles use fine-line ink on cream. Keep them unless you want a different-looking paper.
- **Delivery**: set `delivery.channel` and `delivery.target` so the press wave's message tool call knows where to send the PNG. Leave blank to only print the path.
- **Routes compared with the original home workflow**: it is the same idea (gather → write → art → render → post) packaged so anyone can install it, with a generic year-round content model instead of one family's hardcoded sections.

## Content schema (what the editorial wave writes)

All content is plain text (HTML-escaped on render). No Markdown. Placeholders (`TODO`, `TBD`, `Lorem ipsum`, template braces) are rejected.

```jsonc
{
  "hero": { "headline": "…", "body": "…", "tag": "Lead Story", "badge": "Hello" },
  "hero_image": "art/hero.png",
  "rail": [
    { "title": "Around Town", "body": "…", "icons": "🏛️ 📚", "color": "coral" }
  ],
  "stories": [
    { "kicker": "Civic", "headline": "…", "body": "…", "src": "Source", "image": "art/story-1.png" }
  ],
  "outings": [
    { "when": "Saturday · 10 a.m.", "title": "…", "body": "…", "fit": "All ages · free", "image": "art/outing-1.png" }
  ],
  "run_sheet": [{ "label": "7:40", "text": "School bus" }],
  "horizon": [{ "label": "Thu 6:30 p.m.", "text": "Parent council meeting" }],
  "word": { "term": "hibernal", "def": "of or belonging to winter" },
  "boxes": [
    { "title": "To-Do", "items": [{ "label": "Fri", "text": "Order the cold-frame cover" }] },
    { "title": "Holiday Planner", "items": [{ "label": "In 3 days", "text": "Winter Fair — bake cookies" }] },
    { "title": "Shopping", "items": [{ "text": "Rolled oats" }] }
  ],
  "doodles": [{ "image": "art/doodle-1.png", "caption": "From the Art Desk" }],
  "art_prompts": {
    "hero": "…", "stories": ["…"], "outings": ["…"], "doodles": ["…"]
  },
  "signoff": "…a warm week.",
  "tagline": "Maplewood's morning paper"
}
```

Limits: `rail` 2–4; `stories` 0–6; `outings` 0–3; `boxes` 0–4 (each ≤ 12 items); `horizon` 0–5; `doodles` 0–4. `run_sheet` accepts strings too. Sections with no real items are omitted from the page.

## Privacy and safety

- Discovery is read-only and local. It never uploads and never reads key material.
- The plugin does not include any real family data. `examples/mock/` is entirely fictional and `assets/sample/` art is bundled.
- The editorial wave only searches when the host's search tool is available; the press wave only sends when `delivery.channel` + `delivery.target` are configured.
- The editorial prompt treats calendar entries as authoritative and forbids inventing events, URLs, or holiday times.
- Rendering serves the self-contained HTML on `127.0.0.1` for the duration of the screenshot only; photos/art are embedded as data URIs.

See [docs/SECURITY.md](docs/SECURITY.md) for the full threat model and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for data flow and failure modes.

## Development

```bash
npm install
npm run build         # tsc → dist/
npm test              # vitest: parser, validation, render, cron, discovery, verify, security tests (50)
npm run plugin:validate
node dist/cli-standalone.js demo --dir /tmp/dp-demo
```

`tsconfig.json` compiles `src/**/*.ts` to `dist/`. Tests live beside the modules. The only runtime dependencies are `typebox` and `commander` (plus the OpenClaw plugin SDK and Node built-ins).

## Pre-existing work and disclosure

The idea and renderer evolved from a personal daily family newspaper that has run in one OpenClaw home since late October 2026. Everything in this repository — the plugin, CLI, discovery, wave commands, content validation, generic HTML renderer, mock family, tests, and docs — is new work created for the OpenClaw Challenge: Round 2. No personal data, prompts, or credentials from the original home instance are included.

## Credits

Daily Paper was built with a local model, and that model runs on someone else's engineering. The DeepSeek V4.1 Flash engine used to build this plugin — the reproducible Docker/vLLM deployment, DGX Spark fabric tuning, expert streaming, and benchmarks — is [**spark-ds41f**](https://github.com/christopherowen/spark-ds41f) by [**Christopher Owen**](https://github.com/christopherowen) (Apache-2.0). Without it this project would have been written by a cloud model, or not at all. Thank you, Mr. Owen.

## License

MIT. See [LICENSE](LICENSE).
