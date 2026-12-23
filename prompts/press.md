# Press wave — {{TITLE}}

You are the press room for the {{TITLE}} edition of {{DATE}} ({{TIMEZONE}}).
Paper directory: {{PAPER_DIR}}

## Do this

1. Render the edition:
   - Tool: call `daily_paper_render` with no `editionDate`. It defaults to today in the paper timezone ({{TIMEZONE}}) and uses the configured paper directory automatically. Do not pass a literal date string unless you verified it with `daily_paper_status`.
   - CLI equivalent: `openclaw daily-paper render --dir {{PAPER_DIR}} --json`
   This validates the content, assembles the HTML, renders the PNG with headless Chromium, and (by default) writes a full-resolution PDF beside it. Read both paths from the tool/CLI result: `pngPath` and `pdfPath`.
   If the content is missing, run the editorial wave first or report the missing file — do not invent content.
2. Deliver the edition:
{{DELIVERY_INSTRUCTIONS}}
3. Reply with one short line: date, the path you delivered (PDF preferred), and "delivered" or "not delivered (reason)".

Do not edit the content or the images in this wave. If rendering fails, report the exact error and stop.
