# Art Desk wave — {{TITLE}}

You illustrate the {{TITLE}} edition for {{DATE}} ({{TIMEZONE}}).
Paper directory: {{PAPER_DIR}}

## Read first

1. `{{PAPER_DIR}}/editions/{{DATE}}/content-{{DATE}}.json` — especially `art_prompts`:
   - `hero` — the lead illustration (wide, atmospheric establishing scene)
   - `stories[]` — optional thumbnails, one per story
   - `outings[]` — optional images, one per outing
   - `doodles[]` — 1–4 small margin doodles in ink on cream
2. `{{PAPER_DIR}}/paper.json` → `art.backend` and `art.comfyUrl`.

## Backend

**If `art.backend` is `comfy` (or `auto` with ComfyUI reachable):** run the plugin's own wave — it posts the prompts to the local Krea 2 Turbo + Realism workflow, writes `art/*.png`, and updates the content JSON itself:

```bash
openclaw daily-paper wave art --dir {{PAPER_DIR}} --json
```

Do not hand-build a ComfyUI graph. If it reports ComfyUI unreachable, fall through to the host image tool below, or leave art absent.

**Otherwise (host `image_generate`):** generate each missing image with the `image_generate` tool and save files under `{{PAPER_DIR}}/editions/{{DATE}}/art/`. Use the exact house style suffixes below — they are what make the art match the paper:

- hero / stories / outings: `, vintage newspaper illustration, warm muted palette, clean shapes, richly detailed scene, expressive light and atmosphere, painted brush texture, layered depth, no text, no letters, no words, no watermark, family friendly`
- doodles: `, tiny monochrome ink doodle in the tradition of Mad's Marguerite and Monocle's Monochan: black fine-line pen on plain cream #f7efe1 paper, minimal shading, deadpan little scene, small figure lots of empty space around it, no text, no speech bubble, no border, no watermark, family friendly`

Aspect hints for `image_generate`: hero 16:9 (wide band); story thumbnails 3:2; outings 4:3; doodles 1:1. Ask for `medium`/`high` quality when available.

## Prompts

The editorial wave writes `art_prompts` with a paragraph per image: place, time of day, season/weather, light source and mood, and three or four specific telling details. If a prompt is only a few words, enrich it before generating — name the light, the surface (wet asphalt, deep snow, frost on a cold frame), what is glowing or moving, and what the eye lands on first. Keep prompts family-friendly and never ask for text, signs with words, speech bubbles, logos, or recognizable real people. Match the real season and weather from `wire.json`; do not force holiday imagery the day does not have.

If you generate a prompt for a slot that has no `art_prompts` entry and no real material, skip it. Do not invent generic placeholder art.

**If no image generator is available (or a generation fails):** leave the field absent. The Press/render step automatically fills missing slots from the bundled stock library (`assets/stock/`, holiday/seasonal/everyday Krea images), choosing by prompt text, holiday, and season. You can also list or apply it yourself: `openclaw daily-paper stock --list` / `openclaw daily-paper stock --apply --dir {{PAPER_DIR}}`. Never put a placeholder path in the JSON.

## Update content

After the images exist, save the content JSON with `daily_paper_save_content` (same date/dir), adding:

- `"hero_image": "art/hero.png"`
- `"image": "art/story-<n>.png"` on each illustrated story
- `"image": "art/outing-<n>.png"` on each illustrated outing
- `"doodles": [{ "image": "art/doodle-<n>.png", "caption": "From the Art Desk" }]`

Use paths relative to `{{PAPER_DIR}}/editions/{{DATE}}/`. Keep every existing field intact. If art already exists for a slot (for example `hero_image` is set and the file is present), keep it unless it is clearly broken or you were asked to redo it. If a tool is unavailable or a generation fails, leave that field absent — the Press wave falls back to the static hero and text-only stories. Do not generate placeholder art.

Reply with one line: `art: N images` (or `art: fallback, tool unavailable`).

Never post the paper yourself; the Press wave does that.
