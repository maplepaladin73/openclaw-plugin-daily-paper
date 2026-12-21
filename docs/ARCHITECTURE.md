# Architecture

## Why this shape

A newspaper is not one prompt. It is a small newsroom with a deadline:

1. find out what the desk has (resources),
2. gather the fixed facts (weather, calendar, lists),
3. make editorial judgments (what matters today),
4. illustrate it,
5. print and deliver it.

Daily Paper makes each of those a separate, inspectable step. A failure in one step degrades the page instead of corrupting the whole run, and any step can be re-run alone.

## Components

```
openclaw-plugin-daily-paper
├── src/index.ts         plugin entry: 6 tools, CLI registration, /paper command
├── src/cli.ts           `openclaw daily-paper …` (Commander)
├── src/config.ts        paper.json: defaults, merge, edition paths
├── src/discover.ts      read-only source discovery → sources.json
├── src/verify.ts        setup verification: real gather, source counts, sentinel check
├── src/gather.ts        wire (weather) + local (calendar/routines/todos/shopping/planner)
├── src/content.ts       edition schema + validation (placeholders, bounds, escaping)
├── src/editorial.ts     editorial prompt + optional OpenAI-compatible call
├── src/style.ts         house art direction: style suffixes, sizes, prompt guide
├── src/art.ts           Krea 2 ComfyUI client + edition art generation
├── src/stock.ts         bundled stock library scoring + fallback fill at press time
├── src/render.ts        generic HTML builder + headless Chromium PNG
├── src/edition.ts       validate → render orchestration, status, latest.json
├── src/waves.ts         wave dispatch, install wiring, demo (mock edition)
├── src/cron.ts          five cron specs, prompt rendering, registration
├── prompts/             editorial.md, press.md (agent-turn prompts)
├── examples/mock/       fictional family data for tests and `demo`
└── assets/sample/       bundled sample illustrations
```

No daemon, no database, no queue. State is files under the paper directory. The only external processes are headless Chromium (press), optional `openclaw cron add` (installer), and optional `python3` + Pillow (canvas trim; failure is ignored).

## Data flow

```
                 ┌────────────────────┐
 discover ──────▶│ sources.json       │
 (read-only)     └────────────────────┘
                           │
   wire  ──▶ editions/<date>/wire.json      (weather)
   local ──▶ editions/<date>/local.json     (calendar, run sheet, horizon, boxes inputs)
                           │
               ┌───────────▼───────────┐
               │ editorial (agent or   │──▶ content-<date>.json
               │ configured LLM)       │
               └───────────┬───────────┘
                           │
                 art (ComfyUI command wave, or stock fallback)
                           │  updates content JSON with image paths
                           ▼
                 press ──▶ HTML ──▶ PNG ──▶ message tool delivery
```

### Wave contracts

| Wave | Mode | Reads | Writes | Failure behaviour |
|---|---|---|---|---|
| `discover` | command | OpenClaw config (presence), workspace files, session store metadata, integration probes | `sources.json` | Never throws on missing sources; records status/evidence |
| `wire` | command | `paper.json` location(s), wttr.in / Open-Meteo | `editions/<date>/wire.json` | Weather failure → empty list + note; page still renders |
| `local` | command | `calendar.json`/`.ics`/command, `routines.json`, `todos.json`, `shopping.json`, `holiday-planner.json` | `editions/<date>/local.json` | Missing files → empty lists + notes |
| `editorial` | agent turn (or LLM) | `sources.json`, `wire.json`, `local.json`, web search | `content-<date>.json` | Validation rejects placeholders/bounds; nothing is written if invalid |
| `art` | command | content JSON + `art_prompts`, Krea workflow | `art/*.png`, updated content JSON | ComfyUI down or no workflow → press fills every slot from the stock library |
| `press` | agent turn | content JSON, `wire.json`, images, stock library | HTML, PNG, `press-<date>.json`, `latest.json` | Missing images are filled from stock; missing Chromium or invalid content → named error, no PNG |

## Design decisions

**Deterministic gathering, model-written editing.** Weather and calendar facts are fetched by plain code, not by the model. The model only decides what the day's front page says, and it must fit a strict JSON schema. This keeps invented events out of a family document.

**The renderer is generic, not a template swap.** The original home workflow used regex replacement into a hand-written HTML page. Here `buildEditionHtml` assembles the page from a typed content object: sections are included only when present, boxes are data-driven, and images are embedded as data URIs. Adding a new back-page box requires no CSS or regex changes.

**Atomic-ish writes.** JSON files are written to a temp path and renamed. A crash mid-write does not leave a half-written `content.json` that the press wave would reject.

**Chromium over loopback.** The self-contained HTML is served on `127.0.0.1` for the seconds it takes to screenshot. This avoids filesystem restrictions (including snap-confined Chromium), and means images never need to be reachable from the browser. The screenshot is written inside the home directory first, then copied to the paper directory, for the same reason.

**The art desk is part of the plugin.** The paper's look is a house style, not an afterthought: two suffix presets (painterly newspaper illustration for scenes, fine-line ink on cream for doodles), fixed slot sizes, and a pure-Node client for the Krea 2 Turbo + Realism ComfyUI workflow. The workflow graph is found structurally (KSampler → CLIPTextEncode positive, EmptyLatentImage, SaveImage), so variants keep working. When no local workflow exists, the art wave is a no-op and the press falls back to bundled stock art; the editorial prompt carries the art-direction guide so image prompts are written as rich paragraphs, not keywords.

**Stock keeps the page whole when the generator is absent.** A reader never sees a headline floating over an empty hero band. `stock.ts` scores each entry by whole-word prompt tags, holiday hints (menorah, challah, fireworks…), and season; holiday-tagged art is penalised heavily unless the prompt names that holiday, so an ordinary snowy morning gets the winter scene, not Christmas. The press copies a matching file into `editions/<date>/art/` and writes the path back into the content JSON. Existing commissioned/generated art is never replaced, and `art.stockFallback=false` turns the behaviour off. Entries are generated with the same Krea 2 house style (and the separate ink doodle style), so a stock page looks like a generated one.

**Demo first.** `daily-paper demo` runs the full render pipeline with a fictional family and bundled illustrations. Judges, new users, and tests get a real PNG without configuring a model, search, calendar, or network.

**Cron registration is explicit.** `install` creates config and runs discovery; it registers nothing until `--register` is passed. The printed specs can be reviewed or copied by hand. This matches the "no surprise automation" principle and makes the installer safe to run in a live OpenClaw install.

## Session history in discovery

OpenClaw session stores vary by version and host. Discovery therefore:

- counts files and recent activity in `~/.openclaw/agents/*/sessions` and `~/.openclaw/sessions/main/logs`,
- opens at most a handful of recent uncompressed `.jsonl` files, and extracts short user-line topics,
- never decompresses archives and never writes into those directories.

If nothing readable is found, it records counts and moves on. The editorial wave can use the topics as background, never as facts.

## Testing

- Unit: content validation (placeholders, bounds, normalization), calendar/ICS/list/planner/routine parsers, HTML builder (escaping, dropped sections, weather, missing images), cron specs (ordering, declaration keys, stale-date guard, quoting), discovery (temp workspace/config, no network).
- Manual/e2e: `node dist/cli-standalone.js demo` renders a 1400px PNG; `openclaw plugins validate` checks the manifest and entry.
