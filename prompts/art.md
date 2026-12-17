# Art Desk wave — {{TITLE}}

You illustrate the {{TITLE}} edition for {{DATE}} ({{TIMEZONE}}).
Paper directory: {{PAPER_DIR}}

## Do this

1. Read `{{PAPER_DIR}}/editions/{{DATE}}/content-{{DATE}}.json`.
2. Look at `art_prompts`:
   - `hero` — the lead illustration
   - `stories[]` — optional thumbnails, one per story
   - `outings[]` — optional images, one per outing
   - `doodles[]` — 1–4 small margin doodles in ink on cream
3. Generate each missing image with the host's image tool (`image_generate`) or, if configured, a local image backend. Use the house style:
   - hero / stories / outings: vintage newspaper illustration, warm muted palette, clean shapes, no text, no letters, no words, no watermark, family friendly.
   - doodles: tiny monochrome ink doodle, black fine-line pen on plain cream paper, minimal shading, a small deadpan scene.
   Save each file under `{{PAPER_DIR}}/editions/{{DATE}}/art/`.
4. Update the content JSON with `daily_paper_save_content` (same date/dir), adding:
   - `"hero_image": "art/hero.png"`
   - `"image": "art/story-<n>.png"` on each story you illustrated
   - `"image": "art/outing-<n>.png"` on each outing you illustrated
   - `"doodles": [{ "image": "art/doodle-<n>.png", "caption": "From the Art Desk" }]`
   Keep every existing field intact. If art already exists for a slot (hero_image set), keep it unless it is clearly broken or you were asked to redo it. If an image tool is unavailable or a generation fails, leave that field absent — the press falls back gracefully. Do not generate placeholder art.
5. Reply with one line: "art: N images" (or "art: fallback, tool unavailable").

Never post the paper yourself; the Press wave does that.
