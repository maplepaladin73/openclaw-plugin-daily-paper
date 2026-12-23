import fs from "node:fs";
import path from "node:path";
import { editionPaths, loadConfig, type PaperConfig } from "./config.js";
import { sanitizeContent, validateContent, type EditionContent, type ValidationResult } from "./content.js";
import { buildEditionHtml, renderEditionPng, type PressResult, type WireData } from "./render.js";
import { applyStockImages } from "./stock.js";
import { ensureDir, exists, readJson, writeJson } from "./util.js";

export class ContentValidationError extends Error {
  errors: string[];
  constructor(errors: string[]) {
    super(`Invalid edition content:\n- ${errors.join("\n- ")}`);
    this.name = "ContentValidationError";
    this.errors = errors;
  }
}

export function saveEditionContent(
  paperDir: string,
  date: string,
  content: unknown,
  opts: { force?: boolean } = {},
): { contentPath: string; validation: ValidationResult; content: EditionContent } {
  const validation = validateContent(content);
  if (!validation.ok && !opts.force) throw new ContentValidationError(validation.errors);
  const paths = editionPaths(paperDir, date);
  ensureDir(paths.dir);
  const cleaned = sanitizeContent(content);
  writeJson(paths.content, cleaned);
  return { contentPath: paths.content, validation, content: cleaned };
}

export function loadEditionContent(paperDir: string, date: string): { content: EditionContent | null; contentPath: string } {
  const paths = editionPaths(paperDir, date);
  const content = readJson<EditionContent>(paths.content, null);
  return { content, contentPath: paths.content };
}

export function loadWire(paperDir: string, date: string): WireData | null {
  const paths = editionPaths(paperDir, date);
  return readJson<WireData>(paths.wire, null);
}

export interface EditionRenderSummary {
  date: string;
  pngPath: string;
  /** Second sheet when render.pages = 2. */
  page2Path?: string;
  /** Full-resolution PDF beside the PNG (absent if PDF generation was off or failed). */
  pdfPath?: string;
  htmlPath: string;
  contentPath: string;
  warnings: string[];
  validation: ValidationResult;
  chromium: string;
  trimmedTo: number | null;
}

export async function renderEdition(opts: {
  paperDir: string;
  date: string;
  config?: PaperConfig;
  keepHtml?: boolean;
}): Promise<EditionRenderSummary> {
  const paperDir = path.resolve(opts.paperDir);
  const config = opts.config ?? loadConfig(paperDir).config;
  const date = opts.date;
  const paths = editionPaths(paperDir, date);
  const contentFile = readJson<unknown>(paths.content, null);
  if (!contentFile) {
    throw new Error(`No edition content at ${paths.content}. Run the editorial wave first (or copy an example).`);
  }
  const validation = validateContent(contentFile);
  if (!validation.ok) throw new ContentValidationError(validation.errors);
  const stock = applyStockImages({ paperDir, date, config, content: contentFile, save: true });
  const content = stock.content as EditionContent;
  const wire = loadWire(paperDir, date);
  const built = buildEditionHtml(content, config, date, wire, { baseDir: paths.dir });
  const press = await renderEditionPng(built.html, paths.html, paths.png, config, { keepHtml: opts.keepHtml });
  const summary: EditionRenderSummary = {
    date,
    pngPath: paths.png,
    page2Path: press.page2Path,
    pdfPath: press.pdfPath,
    htmlPath: paths.html,
    contentPath: paths.content,
    warnings: [...built.warnings, ...press.warnings],
    validation,
    chromium: press.chromium,
    trimmedTo: press.trimmedTo ?? null,
  };
  writeJson(paths.pngMeta, {
    date,
    renderedAt: new Date().toISOString(),
    pngPath: paths.png,
    page2Path: press.page2Path ?? null,
    pdfPath: press.pdfPath ?? null,
    htmlPath: opts.keepHtml ? paths.html : null,
    warnings: summary.warnings,
    chromium: press.chromium,
    trimmedTo: press.trimmedTo ?? null,
  });
  writeJson(path.join(paperDir, "latest.json"), {
    date,
    pngPath: paths.png,
    page2Path: press.page2Path ?? null,
    pdfPath: press.pdfPath ?? null,
    renderedAt: new Date().toISOString(),
  });
  if (opts.keepHtml === false) {
    try {
      if (exists(paths.html)) fs.unlinkSync(paths.html);
    } catch {
      /* ignore */
    }
  }
  return summary;
}

export function editionStatus(paperDir: string, config: PaperConfig): Record<string, unknown> {
  const latest = readJson<{ date?: string; pngPath?: string; renderedAt?: string }>(path.join(paperDir, "latest.json"), null);
  const sources = readJson<Record<string, unknown>>(path.join(paperDir, config.sources ?? "sources.json"), null);
  return {
    paperDir,
    title: config.title,
    timezone: config.timezone,
    configFile: path.join(paperDir, "paper.json"),
    configExists: exists(path.join(paperDir, "paper.json")),
    sourcesExists: Boolean(sources),
    sourcesGeneratedAt: (sources as any)?.generatedAt ?? null,
    latest: latest ?? null,
    delivery: config.delivery,
  };
}
