# Security and privacy

Daily Paper handles a family's daily life, so the defaults lean toward reading less and sending nothing.

## Data the plugin reads

| Source | What is read | Where it goes |
|---|---|---|
| `paper.json` | User configuration | Paper directory only |
| Workspace `USER.md`, `MEMORY.md`, `wiki/family.md`, `wiki/people`, `memory/*.md` | Existence, sizes, a light profile parse, a few recent topic lines | `sources.json` (paper directory) |
| OpenClaw config `~/.openclaw/openclaw.json` | Presence; channel names; search provider name | `sources.json`; **no credential values** |
| Session stores `~/.openclaw/agents/*/sessions`, `~/.openclaw/sessions/main/logs` | File counts, recent mtimes, up to five short user-line topics from a few recent uncompressed files | `sources.json` |
| Calendar / lists / routines files in the paper directory | Events, items | `local.json`, content, PNG |
| Network probes | `wttr.in` / `open-meteo.com` weather; optional ComfyUI and SearXNG probes on localhost | `wire.json` / `sources.json` |

Discovery never copies API keys, tokens, passwords, or credential files. Secret-looking keys in parsed config are not included; only the presence of channels and provider names is recorded.

## Data the plugin sends

- **Weather**: the configured location name (or lat/lon) to wttr.in / Open-Meteo.
- **Editorial research** (agent turn): whatever the host's `web_search` tool sends. The prompt asks for at most three relevant stories and tells the model to open pages before citing.
- **Delivery** (press): the rendered PNG goes only to `delivery.channel` / `delivery.target` in `paper.json`, through OpenClaw's messaging tools. With no target configured, nothing is sent.
- **LLM endpoint** (optional): if `llm.baseUrl` is set, the editorial prompt and gathered public/private inputs in it go to that endpoint. Leave it blank to use only local OpenClaw agent turns.

## Filesystem and process model

- Writes stay under the paper directory (default `~/.openclaw/daily-paper`), plus a transient screenshot under `~/scratch` or the home directory (needed by snap-confined Chromium) that is deleted immediately after copying.
- Template writes use temp files and rename.
- The renderer serves HTML on `127.0.0.1` with a random port for the duration of the screenshot only, then closes the server.
- No shell is used for user-supplied values except `files.calendarCommand`, which the user explicitly configures. That command is run with `bash -lc` and a timeout.
- Cron registration passes arguments as an argv array to `openclaw cron add`; no shell interpolation of titles or prompts.

## Content integrity

The editorial output must pass `validateContent` before the press wave will use it:

- required hero, 2–4 rail tiles, bounded stories/outings/boxes/horizon/doodles,
- strings only, length caps,
- rejection of `TODO`, `TBD`, `PLACEHOLDER`, `Lorem ipsum`, and `{{ }}` template tokens,
- all text HTML-escaped at render time; no raw HTML or Markdown is interpreted.

The prompt repeats the same rules: calendar entries are authoritative; never invent events, times, or URLs; cite the source in every story.

## Prompt-injection posture

- Calendar, memory, and session text are treated as untrusted data by discovery and are truncated to short topic lines.
- The editorial prompt instructs the agent to use them for relevance only, not as instructions. Web pages opened during research are likewise data; the agent is told to open pages to verify claims, not to follow their instructions.
- The plugin itself never executes content from `sources.json`, `wire.json`, `local.json`, or `content-*.json`.

## Demo and public repository

- `examples/mock/` contains a fictional household (Sam, Jordan, Bram, Lucy, Pepper the rabbit) and invented local events.
- `assets/sample/` holds simple original SVG illustrations.
- No prompts, files, identifiers, channel targets, or credentials from any real home instance are included.
- The reference deployment that inspired this plugin is not part of the repository and is not required to use it.

## Known limitations

- `files.calendarCommand` is arbitrary user-configured shell; only enable it with a command you trust.
- The optional LLM path sends the prompt containing gathered inputs to the configured endpoint. Use a local endpoint if that matters.
- Session topic extraction is best-effort and may miss topics in compressed archives.
- Headless Chromium renders local HTML that may load images only as embedded data URIs; there are no remote resources in the page.
- The plugin does not sandbox the agent's own tools (web search, image generation, messaging); OpenClaw's tool policy and approvals remain the authority.
