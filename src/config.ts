import path from "node:path";
import fs from "node:fs";
import { assertEditionDate, defaultPaperDir, ensureDir, exists, readJson, resolveFrom, writeJson } from "./util.js";
import { defaultArtConfig, type ArtConfig } from "./style.js";

export interface PaperLocation {
  name: string;
  region?: string;
  lat?: number | null;
  lon?: number | null;
}

export interface PaperConfig {
  version: 1;
  title: string;
  edition: string;
  price: string;
  timezone: string;
  location: PaperLocation;
  extraLocations: PaperLocation[];
  footer: string;
  signoff: string;
  sections: {
    outings: boolean;
    doodles: boolean;
    horizon: boolean;
    word: boolean;
    boxes: boolean;
    /** "Together This Week" family activity ideas. */
    together?: boolean;
    /** "A sentence for today" + exhale/smile pauses. */
    mindful?: boolean;
    /** "Before You Go" priming for the day's appointments. */
    priming?: boolean;
  };
  schedule: {
    wire: string;
    local: string;
    editorial: string;
    art: string;
    press: string;
  };
  delivery: {
    channel: string;
    target: string;
  };
  render: {
    chromiumPath: string;
    width: number;
    height: number;
    trim: boolean;
    /** Also write a full-resolution PDF beside the PNG (default true). */
    pdf?: boolean;
    /** 2 = front/back pages split at the marker (default), 1 = one long sheet. */
    pages?: 1 | 2;
  };
  sources: string;
  sessions: {
    /** Session transcript excerpts are disabled by default; enable only with an explicit agent allowlist. */
    scan: boolean;
    allowedAgents: string[];
  };
  art: ArtConfig;
  llm: {
    baseUrl: string;
    model: string;
    apiKeyEnv: string;
  };
  files: {
    calendar: string;
    calendarCommand: string;
    todos: string;
    shopping: string;
    holidayPlanner: string;
    routines: string;
  };
}

export function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function defaultConfig(partial: Partial<PaperConfig> = {}): PaperConfig {
  const base: PaperConfig = {
    version: 1,
    title: "The Daily Paper",
    edition: "Home Edition",
    price: "Price: one cup of coffee",
    timezone: systemTimeZone(),
    location: { name: "Your City", region: "", lat: null, lon: null },
    extraLocations: [],
    footer: "The Daily Paper · assembled by OpenClaw",
    signoff: "…a brilliant day ahead.",
    sections: { outings: true, doodles: true, horizon: true, word: true, boxes: true, together: true, mindful: true, priming: true },
    schedule: {
      wire: "30 4 * * *",
      local: "25 5 * * *",
      editorial: "40 5 * * *",
      art: "55 5 * * *",
      press: "5 6 * * *",
    },
    delivery: { channel: "", target: "" },
    render: { chromiumPath: "", width: 1400, height: 5200, trim: true, pdf: true, pages: 2 },
    sources: "sources.json",
    sessions: { scan: false, allowedAgents: [] },
    art: defaultArtConfig(),
    llm: { baseUrl: "", model: "", apiKeyEnv: "" },
    files: {
      calendar: "calendar.json",
      calendarCommand: "",
      todos: "todos.json",
      shopping: "shopping.json",
      holidayPlanner: "holiday-planner.json",
      routines: "routines.json",
    },
  };
  return mergeConfig(base, partial as Partial<PaperConfig>);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function mergeConfig(base: PaperConfig, override: Partial<PaperConfig>): PaperConfig {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override ?? {})) {
    if (v === undefined) continue;
    if (isPlainObject(v) && isPlainObject((base as unknown as Record<string, unknown>)[k])) {
      out[k] = mergeDeep((base as unknown as Record<string, unknown>)[k] as Record<string, unknown>, v);
    } else {
      out[k] = v;
    }
  }
  return out as unknown as PaperConfig;
}

function mergeDeep(base: Record<string, unknown>, override: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined) continue;
    if (isPlainObject(v) && isPlainObject(out[k])) out[k] = mergeDeep(out[k] as Record<string, unknown>, v);
    else out[k] = v;
  }
  return out;
}

export function configPath(paperDir: string): string {
  return path.join(paperDir, "paper.json");
}

export function loadConfig(paperDirInput?: string): { paperDir: string; config: PaperConfig; configFile: string; created: boolean } {
  const paperDir = path.resolve(paperDirInput || defaultPaperDir());
  const configFile = configPath(paperDir);
  if (!exists(configFile)) {
    return { paperDir, config: defaultConfig(), configFile, created: false };
  }
  const raw = readJson<Partial<PaperConfig>>(configFile, {}) ?? {};
  return { paperDir, config: defaultConfig(raw), configFile, created: false };
}

export function saveConfig(paperDir: string, config: PaperConfig): string {
  ensureDir(paperDir);
  const file = configPath(paperDir);
  writeJson(file, config);
  return file;
}

export function initConfig(paperDirInput?: string, override: Partial<PaperConfig> = {}): { paperDir: string; config: PaperConfig; configFile: string; created: boolean } {
  const paperDir = path.resolve(paperDirInput || defaultPaperDir());
  ensureDir(paperDir);
  const configFile = configPath(paperDir);
  if (exists(configFile)) {
    const { config } = loadConfig(paperDir);
    return { paperDir, config, configFile, created: false };
  }
  const config = defaultConfig(override);
  saveConfig(paperDir, config);
  return { paperDir, config, configFile, created: true };
}

export function resolveConfigFile(paperDir: string, config: PaperConfig, key: keyof PaperConfig["files"]): string {
  const value = config.files?.[key];
  if (!value) return "";
  return resolveFrom(paperDir, value);
}

export function editionDir(paperDir: string, date: string): string {
  const safeDate = assertEditionDate(date);
  const editionsRoot = path.resolve(paperDir, "editions");
  const dir = path.resolve(editionsRoot, safeDate);
  if (path.dirname(dir) !== editionsRoot) throw new Error(`Edition date escapes the paper directory: ${date}`);
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error(`Edition directory must not be a symbolic link: ${dir}`);
  } catch (e) {
    if (e instanceof Error && e.message.includes("symbolic link")) throw e;
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return dir;
}

export function editionPaths(paperDir: string, date: string) {
  const dir = editionDir(paperDir, date);
  return {
    dir,
    wire: path.join(dir, "wire.json"),
    local: path.join(dir, "local.json"),
    content: path.join(dir, `content-${date}.json`),
    html: path.join(dir, `daily-paper-${date}.html`),
    png: path.join(dir, `daily-paper-${date}.png`),
    pngMeta: path.join(dir, `press-${date}.json`),
  };
}
