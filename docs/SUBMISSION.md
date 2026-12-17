# DEV submission draft — Daily Paper

**Static submission info**

- Challenge: OpenClaw Challenge: Round 2
- Track: **Workshop Wonders**
- Repo: `[REPO_URL]`
- Demo video: `[VIDEO_URL]`
- Live sample edition: `docs/sample-edition.png`
- Published plugin: `[CLAWHUB_URL]` (pending publish)

Replace bracketed placeholders after publish. Paste the article body below into DEV (Markdown).

---

## Daily Paper: a family newspaper press for OpenClaw

Every family has a morning problem. The weather is in one app, the day's schedule is in another, the school notice is in an inbox, the to-do list is on the fridge, the holiday shopping list is in someone's head, and nobody remembers that the library reopens on Saturday. Someone usually assembles all of that by hand — or nobody does.

**Daily Paper** is an OpenClaw plugin that does that assembly while you sleep. It discovers what your OpenClaw already knows about your household, gathers the day in scheduled waves, writes and illustrates a one-page newspaper, renders it to a PNG, and sends it to the family chat.

It is a real OpenClaw plugin — not a single prompt: TypeScript tool entry, manifest, four agent tools, a CLI, a `/paper` command, wave prompts, a cron installer, 26 tests, and a mock family so anyone can see a finished edition without configuring a model.

### What a morning looks like

Five waves run on cron:

- **wire** — weather for the household location (wttr.in, with an Open-Meteo fallback).
- **local** — calendar, weekly routines, to-dos, shopping list, and holiday planner become today's run sheet, horizon, and back-page boxes.
- **editorial** — an OpenClaw agent reads the gathered files and the discovery map, searches for a few stories that actually matter to this household, and saves the day's content as strict JSON.
- **art** — an agent generates the lead illustration, optional thumbnails, outing images, and 1–4 margin doodles.
- **press** — validates the content, assembles the HTML, renders a 1400px PNG in headless Chromium, and delivers it through OpenClaw messaging.

The result is a warm, readable front page: a lead story, four color rail tiles, three newspaper columns, weather-gated outings, a run sheet, what's on the horizon, a word of the day, and extra boxes for the **To-Do** list, **Holiday Planner**, and **Shopping**.

### Why it is year-round

The challenge was to be a Workshop Wonder without being tied to a season. Nothing in the renderer or prompts knows what month it is. Christmas, Hanukkah, a winter fair, a summer road trip, a tax deadline, a family birthday — they are all just calendar items, planner entries, and household profile. Sections are honest-size: the schema lets the editorial wave drop outings, stories, or boxes it has no real material for. A missing section disappears; a missing image falls back to bundled art; missing weather still prints the page.

The extras are data, not seasonal code:

- `todos.json` → a **To-Do** box
- `holiday-planner.json` → a **Holiday Planner** box with dates and shopping notes
- `shopping.json` → a **Shopping** box
- `routines.json` + calendar → today's run sheet and the coming week
- any other named box in the content JSON

### How discovery works

Before the first paper, `openclaw daily-paper discover` writes a read-only `sources.json`:

- environment (platform, timezone, Chromium, workspace path),
- workspace resources and memory days, plus a light household profile parse,
- session store counts and a handful of recent user-line topics,
- integration status for calendar, weather, search, image generation, delivery, to-dos and shopping,
- which waves are ready and what still needs setup.

It never copies credentials. The discovery map lives only in the paper directory. Then `openclaw daily-paper install --register` creates the five cron jobs with exact prompts, tool allowlists, and declaration keys so re-running does not duplicate them.

### Try it

```bash
openclaw plugins install openclaw-plugin-daily-paper
openclaw daily-paper demo
```

`demo` renders a complete mock edition under `./.daily-paper-demo/` with no network and no model. The bundled family is fictional: Sam, Jordan, Bram, Lucy, and Pepper the rabbit.

For a real paper:

```bash
openclaw daily-paper install \
  --title "The Hollis Paper" --edition "Maplewood Edition" \
  --location "Maplewood" --timezone "America/Toronto" \
  --channel telegram --target "<chat id>"
openclaw daily-paper discover
openclaw daily-paper install --register
```

### Under the hood

- **Deterministic gather, model-written edit.** Weather and calendar facts are fetched by plain code. The model only decides what the page says, and its JSON must pass a validator that rejects placeholders, template braces, empty required fields, and out-of-bound sections.
- **Generic renderer.** The HTML builder assembles the page from typed content: sections appear only when present, all text is HTML-escaped, images are embedded as data URIs.
- **Pragmatic Chromium.** The self-contained HTML is served on `127.0.0.1` just long enough for a headless screenshot, and the shot is written to a home temp path before being copied into the paper folder (snap-confined Chromium can't reach `/tmp` or dot-directories).
- **Graceful failure.** Weather down? Page still renders. Image tool down? Static hero. Calendar missing? Discovery tells you before the first run.

### What I learned

**A newspaper is not one prompt.** Splitting it into waves made each step inspectable and re-runnable. When the art wave fails, the press wave still prints. When the calendar is empty, the run sheet is empty rather than invented.

**Strict schema beats hopeful prose.** Early experiments with free-form output produced placeholder text and invented events. A validator plus a "calendar entries are authoritative" rule in the prompt fixed more than any model swap.

**Snap Chromium is picky.** The home workflow already knew this; porting the loopback-server and home-scratch tricks into the plugin made the renderer work on a normal Linux box without root.

**Make the demo first.** Having `daily-paper demo` meant every iteration ended with a real PNG, and it gives a new user a reason to keep going.

### Disclosures and pre-existing work

The idea and the page design grew out of a personal daily family newspaper that has run in my OpenClaw home since late October 2026. This repository — plugin, CLI, discovery, wave commands, validation, generic renderer, prompts, mock family, tests, and docs — is new work created for this challenge. No personal data, prompts, credentials, or family content from the original home instance are included. The mock family and sample art are fictional/original.

Everything in the repo is MIT-licensed.

---

*Built with OpenClaw on a mini PC and a Mac mini. The type is DejaVu Serif because a newspaper should look like a newspaper.*
