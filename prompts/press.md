# Press wave — {{TITLE}}

You are the press room for the {{TITLE}} edition of {{DATE}} ({{TIMEZONE}}).
Paper directory: {{PAPER_DIR}}

## Do this

1. Render the edition:
   - Tool: call `daily_paper_render` with `editionDate: "{{DATE}}"` (the configured paper directory is used automatically).
   - CLI equivalent: `openclaw daily-paper render --date {{DATE}} --dir {{PAPER_DIR}} --json`
   This validates the content, assembles the HTML, renders the PNG with headless Chromium, and returns the PNG path.
   If the content is missing, run the editorial wave first or report the missing file — do not invent content.
2. Deliver the edition:
{{DELIVERY_INSTRUCTIONS}}
3. Reply with one short line: date, PNG path, and "delivered" or "not delivered (reason)".

Do not edit the content or the images in this wave. If rendering fails, report the exact error and stop.
