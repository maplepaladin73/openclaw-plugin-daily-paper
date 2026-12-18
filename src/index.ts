import fs from "node:fs";
import path from "node:path";
import { Type } from "typebox";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { generateArtForEdition, saveHostImage } from "./art.js";
import { registerDailyPaperCli } from "./cli.js";
import { editionPaths, loadConfig } from "./config.js";
import { editionStatus, loadEditionContent, renderEdition, saveEditionContent } from "./edition.js";
import { defaultRenderDate } from "./render.js";
import { discover } from "./waves.js";
import { version } from "./version.js";

function paperDirFrom(arg: unknown): string | undefined {
  return typeof arg === "string" && arg.trim() ? arg.trim() : process.env.DAILY_PAPER_DIR || undefined;
}

function textResult(text: string, details: Record<string, unknown> = {}) {
  return { content: [{ type: "text" as const, text }], details };
}

export default definePluginEntry({
  id: "daily-paper",
  name: "Daily Paper",
  description:
    "Turns OpenClaw into a family newspaper press: discovers resources, gathers the day in scheduled waves, writes and illustrates an edition, renders it, and delivers it.",
  register(api) {
    // -----------------------------------------------------------------
    // Agent tools
    // -----------------------------------------------------------------
    api.registerTool({
      name: "daily_paper_discover",
      label: "Daily Paper discovery",
      description:
        "Scan the OpenClaw environment read-only — workspace memory/profile, session history, integrations (calendar, search, images, delivery, to-dos) — and write sources.json for the Daily Paper. Returns a short map of what is available and what needs setup.",
      parameters: Type.Object({
        dir: Type.Optional(Type.String({ description: "Paper directory (default: $DAILY_PAPER_DIR or ~/.openclaw/daily-paper)." })),
        quick: Type.Optional(Type.Boolean({ description: "Skip network probes." })),
      }),
      async execute(_toolCallId: string, params: { dir?: string; quick?: boolean }) {
        const r = await discover(paperDirFrom(params.dir), { quick: Boolean(params.quick) });
        return textResult(r.summary.join("\n"), { paperDir: r.paperDir, sources: r.result });
      },
    });

    api.registerTool({
      name: "daily_paper_brief",
      label: "Read Daily Paper brief inputs",
      description:
        "Read-only: returns today's date plus sources.json, wire.json, and local.json for one edition. Use this in the editorial wave instead of generic read, write, or exec tools; it reads only those three files inside the configured paper directory.",
      parameters: Type.Object({
        editionDate: Type.Optional(Type.String({ description: "Edition date YYYY-MM-DD (default: today in the paper timezone)." })),
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
      }),
      async execute(_toolCallId: string, params: { editionDate?: string; dir?: string }) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const date = params.editionDate || defaultRenderDate(loaded.config);
        const paths = editionPaths(loaded.paperDir, date);
        const read = (file: string): unknown => {
          if (!fs.existsSync(file)) return null;
          try {
            return JSON.parse(fs.readFileSync(file, "utf8"));
          } catch {
            return null;
          }
        };
        const sourcesFile = path.join(loaded.paperDir, "sources.json");
        const brief = {
          date,
          paperDir: loaded.paperDir,
          sources: read(sourcesFile),
          wire: read(paths.wire),
          local: read(paths.local),
        };
        const missing = [
          ...(brief.sources ? [] : ["sources.json"]),
          ...(brief.wire ? [] : ["wire.json"]),
          ...(brief.local ? [] : ["local.json"]),
        ];
        const payload = { ...brief, missing };
        return textResult(JSON.stringify(payload, null, 2), payload);
      },
    });

    api.registerTool({
      name: "daily_paper_art_brief",
      label: "Read Daily Paper art brief",
      description:
        "Read-only: returns one edition's date, saved content, art prompts, existing images, and art backend for the art wave. Use this instead of generic read, write, or exec tools.",
      parameters: Type.Object({
        editionDate: Type.Optional(Type.String({ description: "Edition date YYYY-MM-DD (default: today in the paper timezone)." })),
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
      }),
      async execute(_toolCallId: string, params: { editionDate?: string; dir?: string }) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const date = params.editionDate || defaultRenderDate(loaded.config);
        const { content, contentPath } = loadEditionContent(loaded.paperDir, date);
        if (!content) {
          return textResult(`No content-${date}.json — run the editorial wave first.`, { date, contentPath, content: null });
        }
        const payload = {
          date,
          paperDir: loaded.paperDir,
          contentPath,
          backend: loaded.config.art?.backend ?? "host",
          content,
          artPrompts: content.art_prompts ?? {},
        };
        return textResult(JSON.stringify(payload, null, 2), payload);
      },
    });

    api.registerTool({
      name: "daily_paper_save_image",
      label: "Save Daily Paper host image",
      description:
        "Copy one image generated by the host image_generate tool into the edition's art directory. Validates that the source is a regular PNG/JPEG/WebP/GIF within the size limit and returns the relative image path. Use this instead of exec or write.",
      parameters: Type.Object({
        editionDate: Type.Optional(Type.String({ description: "Edition date YYYY-MM-DD (default: today in the paper timezone)." })),
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
        slot: Type.String({ description: "hero | story | outing | doodle" }),
        index: Type.Optional(Type.Number({ description: "Zero-based story/outing/doodle index (ignored for hero)." })),
        sourcePath: Type.String({ description: "Path to the generated image returned by image_generate." }),
      }),
      async execute(
        _toolCallId: string,
        params: { editionDate?: string; dir?: string; slot: string; index?: number; sourcePath: string },
      ) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const date = params.editionDate || defaultRenderDate(loaded.config);
        const slot = params.slot as "hero" | "story" | "outing" | "doodle";
        if (!["hero", "story", "outing", "doodle"].includes(slot)) throw new Error("slot must be hero, story, outing, or doodle");
        const saved = saveHostImage({
          paperDir: loaded.paperDir,
          date,
          slot,
          index: params.index,
          sourcePath: params.sourcePath,
        });
        return textResult(`Saved ${saved.image} (${saved.bytes} bytes). Add this path to the content JSON with daily_paper_save_content.`, {
          date,
          image: saved.image,
          bytes: saved.bytes,
        });
      },
    });

    api.registerTool({
      name: "daily_paper_save_content",
      label: "Save Daily Paper edition content",
      description:
        "Validate and save the structured content JSON for one edition (hero, rail tiles, stories, outings, run sheet, horizon, word, extra boxes, doodles, art prompts). Use this in the editorial and art waves instead of writing files by hand.",
      parameters: Type.Object({
        editionDate: Type.Optional(Type.String({ description: "Edition date YYYY-MM-DD (default: today in the paper timezone)." })),
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
        content: Type.Any({ description: "The edition content object." }),
      }),
      async execute(_toolCallId: string, params: { editionDate?: string; dir?: string; content: unknown }) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const date = params.editionDate || defaultRenderDate(loaded.config);
        const saved = saveEditionContent(loaded.paperDir, date, params.content);
        const warnings = saved.validation.warnings.length ? `\nwarnings:\n- ${saved.validation.warnings.join("\n- ")}` : "";
        return textResult(`Saved ${saved.contentPath} for ${date}.${warnings}`, {
          contentPath: saved.contentPath,
          date,
          warnings: saved.validation.warnings,
        });
      },
    });

    api.registerTool({
      name: "daily_paper_art",
      label: "Generate Daily Paper illustrations",
      description:
        "Generate the edition's illustrations from its art_prompts using the configured backend (local ComfyUI Krea 2 workflow when art.backend is comfy, or auto with ComfyUI reachable). Updates the content JSON with image paths. Does nothing for host image_generate — use image_generate directly in that setup.",
      parameters: Type.Object({
        editionDate: Type.Optional(Type.String({ description: "Edition date YYYY-MM-DD (default: today in the paper timezone)." })),
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
        force: Type.Optional(Type.Boolean({ description: "Regenerate images even if files already exist." })),
      }),
      async execute(_toolCallId: string, params: { editionDate?: string; dir?: string; force?: boolean }) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const date = params.editionDate || defaultRenderDate(loaded.config);
        const r = await generateArtForEdition({
          paperDir: loaded.paperDir,
          date,
          config: loaded.config,
          force: Boolean(params.force),
        });
        const lines = [
          `art: ${r.generated.length} generated, ${r.skipped.length} kept, ${r.failed.length} failed (${r.backend})`,
        ];
        if (r.notes.length) lines.push(`notes: ${r.notes.join("; ")}`);
        if (r.failed.length) lines.push(...r.failed.map((f) => `failed ${f.slot}: ${f.error}`));
        return textResult(lines.join("\n"), r as unknown as Record<string, unknown>);
      },
    });

    api.registerTool({
      name: "daily_paper_render",
      label: "Render Daily Paper edition",
      description:
        "Validate the saved content, assemble the newspaper HTML, render it to PNG with headless Chromium, and return the PNG path. Use this in the press wave before delivering the file.",
      parameters: Type.Object({
        editionDate: Type.Optional(Type.String({ description: "Edition date YYYY-MM-DD (default: today in the paper timezone)." })),
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
        keepHtml: Type.Optional(Type.Boolean({ description: "Keep the intermediate HTML file." })),
      }),
      async execute(_toolCallId: string, params: { editionDate?: string; dir?: string; keepHtml?: boolean }) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const date = params.editionDate || defaultRenderDate(loaded.config);
        const r = await renderEdition({
          paperDir: loaded.paperDir,
          date,
          config: loaded.config,
          keepHtml: Boolean(params.keepHtml),
        });
        const warn = r.warnings.length ? `\nwarnings:\n- ${r.warnings.join("\n- ")}` : "";
        return textResult(`Rendered ${r.pngPath} (${date}).${warn}`, {
          pngPath: r.pngPath,
          htmlPath: r.htmlPath,
          date,
          warnings: r.warnings,
          trimmedTo: r.trimmedTo,
        });
      },
    });

    api.registerTool({
      name: "daily_paper_status",
      label: "Daily Paper status",
      description: "Show the Daily Paper configuration, discovery state, and latest rendered edition.",
      parameters: Type.Object({
        dir: Type.Optional(Type.String({ description: "Paper directory." })),
      }),
      async execute(_toolCallId: string, params: { dir?: string }) {
        const loaded = loadConfig(paperDirFrom(params.dir));
        const status = editionStatus(loaded.paperDir, loaded.config);
        const latest = status.latest as { date?: string; pngPath?: string } | null;
        const text = [
          `${loaded.config.title} — ${loaded.paperDir}`,
          `timezone: ${loaded.config.timezone}`,
          `sources: ${status.sourcesExists ? `present (${status.sourcesGeneratedAt})` : "missing — run daily_paper_discover"}`,
          latest?.date ? `latest: ${latest.date} — ${latest.pngPath}` : "latest: none yet",
        ].join("\n");
        return textResult(text, status);
      },
    });

    // -----------------------------------------------------------------
    // CLI: openclaw daily-paper ...
    // -----------------------------------------------------------------
    api.registerCli(async ({ program }: { program: any }) => registerDailyPaperCli(program), {
      descriptors: [
        {
          name: "daily-paper",
          description: "Daily Paper — a family newspaper assembled by OpenClaw",
          hasSubcommands: true,
        },
      ],
    });

    // -----------------------------------------------------------------
    // Chat command: /paper [status|discover]
    // -----------------------------------------------------------------
    api.registerCommand({
      name: "paper",
      description: "Daily Paper: status or discovery map",
      acceptsArgs: true,
      async handler(ctx: { args?: string }) {
        const arg = (ctx.args ?? "").trim().toLowerCase();
        const dir = paperDirFrom(undefined);
        if (arg.startsWith("disc")) {
          const r = await discover(dir, { quick: true });
          return { text: r.summary.join("\n") };
        }
        const loaded = loadConfig(dir);
        const status = editionStatus(loaded.paperDir, loaded.config);
        const latest = status.latest as { date?: string; pngPath?: string } | null;
        const lines = [
          `**${loaded.config.title}**`,
          `Dir: ${loaded.paperDir}`,
          `Sources: ${status.sourcesExists ? "ready" : "missing (use /paper discover)"}`,
          latest?.date ? `Latest edition: ${latest.date}` : "No edition rendered yet",
          "Waves: wire → local → editorial → art → press",
        ];
        return { text: lines.join("\n") };
      },
    });

    void fs;
    void path;
    void version;
  },
});
