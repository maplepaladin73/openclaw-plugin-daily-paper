import fs from "node:fs";
import path from "node:path";
import { editionPaths, initConfig, loadConfig, saveConfig, type PaperConfig } from "./config.js";
import { discoverResources, discoverySummary } from "./discover.js";
import { renderEdition, type EditionRenderSummary } from "./edition.js";
import { buildEditorialPrompt, runEditorialWithLlm } from "./editorial.js";
import { generateArtForEdition, comfyAvailable } from "./art.js";
import { gatherLocal, gatherWire } from "./gather.js";
import { defaultRenderDate } from "./render.js";
import { ensureDir, exists, packageAsset, readJson, todayInTz, writeJson } from "./util.js";
import type { WaveName } from "./cron.js";

export interface WaveOptions {
  paperDir?: string;
  date?: string;
  json?: boolean;
  config?: PaperConfig;
  keepHtml?: boolean;
}

export interface WaveResult {
  wave: WaveName | string;
  ok: boolean;
  date?: string;
  summary?: string;
  data?: unknown;
  note?: string;
}

export async function runWave(wave: WaveName, opts: WaveOptions = {}): Promise<WaveResult> {
  const loaded = opts.config ? { paperDir: path.resolve(opts.paperDir || ""), config: opts.config } : loadConfig(opts.paperDir);
  const { paperDir, config } = loaded;
  const date = opts.date || defaultRenderDate(config);
  switch (wave) {
    case "wire": {
      const wire = await gatherWire(paperDir, config, date);
      return {
        wave,
        ok: true,
        date,
        summary: `wire: ${wire.weather?.length ?? 0} weather location(s)${wire.notes?.length ? `, ${wire.notes.length} note(s)` : ""}`,
        data: wire,
      };
    }
    case "local": {
      const local = await gatherLocal(paperDir, config, date);
      return {
        wave,
        ok: true,
        date,
        summary: `local: ${local.todayEvents.length} event(s) today, ${local.horizon.length} upcoming, ${local.todos.length} to-do(s), ${local.shopping.length} shopping item(s), ${local.holidayPlanner.length} planner item(s)`,
        data: local,
      };
    }
    case "editorial": {
      if (config.llm?.baseUrl && config.llm?.model) {
        const r = await runEditorialWithLlm({ paperDir, config, date });
        return { wave, ok: true, date, summary: `editorial: saved content via ${r.model}`, data: r };
      }
      const sources = readJson(path.join(paperDir, config.sources ?? "sources.json"), null);
      const prompt = buildEditorialPrompt({ config, paperDir, date, sources: sources as any });
      return {
        wave,
        ok: false,
        date,
        note:
          "No llm configured in paper.json. In the normal setup the editorial wave runs as an OpenClaw agent turn " +
          "(see prompts/editorial.md or `openclaw daily-paper prompt editorial`). Use `daily_paper_save_content` to save the JSON.",
        data: { prompt },
        summary: "editorial: agent turn required (no llm configured)",
      };
    }
    case "art": {
      const backend = config.art?.backend ?? "host";
      const agentNote =
        "The art wave runs as an OpenClaw agent turn using the host's image_generate tool (see prompts/art.md or `openclaw daily-paper prompt art`). " +
        "Set art.backend to \"comfy\" in paper.json to generate locally with the Krea 2 workflow. " +
        "Renderer falls back to static art when images are absent.";
      if (backend === "none") {
        return { wave, ok: true, date, summary: "art: disabled (art.backend=none)", data: { generated: [], skipped: [], failed: [] } };
      }
      if (backend === "host" || (backend === "auto" && !(await comfyAvailable(config)))) {
        return { wave, ok: false, date, note: agentNote, summary: "art: agent turn required" };
      }
      const r = await generateArtForEdition({ paperDir, date, config });
      const unavailable = !r.generated.length && !r.skipped.length && !r.failed.length;
      if (unavailable && r.notes.length) {
        if (backend === "auto") {
          return { wave, ok: false, date, note: `${r.notes.join("; ")}. ${agentNote}`, data: r, summary: "art: agent turn required" };
        }
        return { wave, ok: false, date, note: r.notes.join("; "), data: r, summary: `art: ${r.notes[0]}` };
      }
      return {
        wave,
        ok: r.ok,
        date,
        summary: `art: ${r.generated.length} generated, ${r.skipped.length} kept, ${r.failed.length} failed`,
        note: r.notes.length ? r.notes.join("; ") : undefined,
        data: r,
      };
    }
    case "press": {
      const r = await renderEdition({ paperDir, date, config, keepHtml: opts.keepHtml });
      return {
        wave,
        ok: true,
        date,
        summary: `press: rendered ${r.pngPath}${r.trimmedTo ? ` (${r.trimmedTo}px)` : ""}${r.warnings.length ? `, ${r.warnings.length} warning(s)` : ""}`,
        data: r,
      };
    }
    default:
      throw new Error(`Unknown wave: ${String(wave)}`);
  }
}

export async function discover(paperDirInput?: string, opts: { quick?: boolean } = {}) {
  const { paperDir, config } = loadConfig(paperDirInput);
  const result = await discoverResources(paperDir, config, { quick: opts.quick });
  return { paperDir, config, result, summary: discoverySummary(result) };
}

export { initConfig, loadConfig, saveConfig };

// ---------------------------------------------------------------------------
// Demo (mock family, no model or network required)
// ---------------------------------------------------------------------------

const MOCK_FILES = [
  "calendar.json",
  "routines.json",
  "todos.json",
  "shopping.json",
  "holiday-planner.json",
  "content.json",
  "wire.json",
  "local.json",
  "sources.json",
] as const;

function replaceDateTokens(value: unknown, date: string): unknown {
  if (typeof value === "string") return value.replaceAll("{{DATE}}", date);
  if (Array.isArray(value)) return value.map((v) => replaceDateTokens(v, date));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k.replaceAll("{{DATE}}", date)] = replaceDateTokens(v, date);
    }
    return out;
  }
  return value;
}

export async function demoEdition(opts: { dir?: string; date?: string } = {}): Promise<{
  paperDir: string;
  date: string;
  pngPath: string;
  warnings: string[];
  render: EditionRenderSummary;
}> {
  const paperDir = path.resolve(opts.dir || path.join(process.cwd(), ".daily-paper-demo"));
  ensureDir(paperDir);
  const config = loadConfig(paperDir).config;
  const date = opts.date || todayInTz(config.timezone);
  const mockDir = packageAsset("examples", "mock");
  const sampleDir = packageAsset("assets", "sample");

  // Demo-local config (kept separate from the user's real config if they point --dir elsewhere).
  const demoConfig: PaperConfig = {
    ...config,
    title: "The Daily Paper",
    edition: "Maplewood Edition",
    price: "Price: one cup of coffee",
    location: { name: "Maplewood", region: "Demo", lat: null, lon: null },
    footer: "The Daily Paper · a demo edition · assembled by OpenClaw · mock data",
    llm: { baseUrl: "", model: "", apiKeyEnv: "" },
    delivery: { channel: "", target: "" },
  };
  saveConfig(paperDir, demoConfig);

  const paths = editionPaths(paperDir, date);
  ensureDir(path.join(paths.dir, "art"));
  for (const f of ["demo-hero.png", "demo-story-1.png", "demo-story-2.png", "demo-story-3.png", "demo-outing-1.png", "demo-outing-2.png", "demo-doodle-1.png", "demo-doodle-2.png"]) {
    const src = path.join(sampleDir, f);
    if (exists(src)) fs.copyFileSync(src, path.join(paths.dir, "art", f));
  }

  for (const f of MOCK_FILES) {
    const src = path.join(mockDir, f);
    if (!exists(src)) continue;
    const raw = fs.readFileSync(src, "utf8");
    const parsed = JSON.parse(raw);
    const withDate = replaceDateTokens(parsed, date);
    let target: string;
    if (f === "content.json") target = paths.content;
    else if (f === "wire.json") target = paths.wire;
    else if (f === "local.json") target = paths.local;
    else if (f === "sources.json") target = path.join(paperDir, demoConfig.sources ?? "sources.json");
    else target = path.join(paperDir, f);
    writeJson(target, withDate);
  }

  const render = await renderEdition({ paperDir, date, config: demoConfig, keepHtml: true });
  return { paperDir, date, pngPath: render.pngPath, warnings: render.warnings, render };
}
