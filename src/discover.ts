import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PaperConfig } from "./config.js";
import { resolveConfigFile } from "./config.js";
import { findChromium } from "./render.js";
import {
  ensureDir,
  exists,
  expandHome,
  oneLine,
  probeUrl,
  readJson,
  runCommand,
  todayInTz,
  writeJson,
} from "./util.js";

export type SourceStatus = "available" | "partial" | "missing" | "needs-setup";

export interface IntegrationSource {
  status: SourceStatus;
  detail: string;
  evidence: string[];
  usedBy: string[];
}

export interface DiscoveryResult {
  schema: "openclaw.daily-paper.sources.v1";
  generatedAt: string;
  date: string;
  environment: {
    platform: string;
    arch: string;
    hostname: string;
    node: string;
    timezone: string;
    paperDir: string;
    workspace: string;
    openclawConfig: string;
    gatewayConfigFound: boolean;
    chromium: string | null;
  };
  workspace: {
    found: boolean;
    files: Array<{ path: string; bytes: number; modifiedAt: string }>;
    memoryDays: number;
    recentTopics: string[];
    profile: { owner: string; household: string[] };
  };
  sessions: {
    found: boolean;
    stores: Array<{ path: string; files: number; recent7d: number }>;
    recentTopics: string[];
    note: string;
  };
  integrations: Record<string, IntegrationSource>;
  config: {
    channels: string[];
    webSearchProvider: string;
    deliveryConfigured: boolean;
  };
  recommendations: {
    waves: Array<{ name: string; schedule: string; mode: "command" | "agent"; ready: boolean }>;
    notes: string[];
  };
}

function whichSync(cmd: string): string | null {
  const dirs = (process.env.PATH || "").split(path.delimiter);
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d, cmd);
    try {
      const st = fs.statSync(p);
      if (st.isFile()) return p;
    } catch {
      /* continue */
    }
  }
  return null;
}

function listFiles(dir: string, limit = 200): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => d.name)
      .slice(0, limit);
  } catch {
    return [];
  }
}

function fileInfo(file: string): { path: string; bytes: number; modifiedAt: string } | null {
  try {
    const st = fs.statSync(file);
    return { path: file, bytes: st.size, modifiedAt: st.mtime.toISOString() };
  } catch {
    return null;
  }
}

function workspaceRoot(): string {
  return path.resolve(process.env.OPENCLAW_WORKSPACE || path.join(os.homedir(), ".openclaw", "workspace"));
}

function openclawConfigPath(): string {
  return path.resolve(process.env.OPENCLAW_CONFIG_PATH || path.join(os.homedir(), ".openclaw", "openclaw.json"));
}

function parseOwnerAndHousehold(userMd: string): { owner: string; household: string[] } {
  const household: string[] = [];
  const lines = userMd.split(/\r?\n/);
  let owner = "";
  for (const line of lines.slice(0, 30)) {
    const t = line.replace(/^\s*[-*]\s*/, "").trim();
    if (!t || t.startsWith("#")) continue;
    if (!owner) {
      const m = /^([A-Z][A-Za-z'’-]+)\s*(\(|—|-|,)/.exec(t);
      if (m) owner = m[1];
    }
    if (/^(Wife|Husband|Partner|Children|Kids|Family)\b/i.test(t)) {
      household.push(oneLine(t, 180));
    }
    if (household.length >= 3) break;
  }
  return { owner, household };
}

function recentMemoryTopics(ws: string): { memoryDays: number; topics: string[] } {
  const memDir = path.join(ws, "memory");
  let names: string[] = [];
  try {
    names = fs
      .readdirSync(memDir)
      .filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n))
      .sort()
      .reverse();
  } catch {
    return { memoryDays: 0, topics: [] };
  }
  const topics: string[] = [];
  for (const name of names.slice(0, 3)) {
    try {
      const text = fs.readFileSync(path.join(memDir, name), "utf8").slice(0, 6000);
      const bullets = text.split(/\r?\n/).filter((l) => /^\s*[-*]\s+/.test(l));
      for (const b of bullets.slice(0, 2)) {
        const clean = oneLine(b.replace(/^\s*[-*]\s+/, "").replace(/^`[^`]+`\s*/, ""), 150);
        if (clean) topics.push(`${name.slice(0, 10)}: ${clean}`);
      }
    } catch {
      /* skip unreadable day */
    }
  }
  return { memoryDays: names.length, topics: topics.slice(0, 6) };
}

function scanSessions(config: PaperConfig): DiscoveryResult["sessions"] {
  const home = os.homedir();
  const stores: DiscoveryResult["sessions"]["stores"] = [];
  const topics: string[] = [];
  const candidates: string[] = [];
  const allowed = new Set((config.sessions?.allowedAgents ?? []).map((a) => a.trim()).filter(Boolean));
  if (!config.sessions?.scan || allowed.size === 0) {
    return {
      found: false,
      stores,
      recentTopics: topics,
      note:
        "Session transcript scanning is disabled by default. Enable `sessions.scan` and list approved agent names in `sessions.allowedAgents` in paper.json to include recent user-line topics.",
    };
  }
  const agentsDir = path.join(home, ".openclaw", "agents");
  try {
    for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
      if (entry.isDirectory() && allowed.has(entry.name)) candidates.push(path.join(agentsDir, entry.name, "sessions"));
    }
  } catch {
    /* no agents dir */
  }
  const now = Date.now();
  for (const dir of candidates) {
    if (!exists(dir)) continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
    } catch {
      continue;
    }
    let recent = 0;
    const recentFiles: Array<{ name: string; mtime: number }> = [];
    for (const e of entries) {
      try {
        const st = fs.statSync(path.join(dir, e.name));
        if (now - st.mtimeMs < 7 * 86_400_000) recent++;
        recentFiles.push({ name: e.name, mtime: st.mtimeMs });
      } catch {
        /* ignore */
      }
    }
    stores.push({ path: dir, files: entries.length, recent7d: recent });
    recentFiles.sort((a, b) => b.mtime - a.mtime);
    for (const f of recentFiles.slice(0, 12)) {
      if (topics.length >= 5) break;
      if (!/\.jsonl$/.test(f.name) || /\.trajectory\.jsonl$/.test(f.name)) continue;
      try {
        const raw = fs.readFileSync(path.join(dir, f.name), "utf8").slice(0, 80_000);
        const lines = raw.split(/\r?\n/).filter(Boolean).slice(0, 30);
        for (const line of lines) {
          if (!/"(role|type)"\s*:\s*"user"/.test(line)) continue;
          const m = /"text"\s*:\s*"((?:[^"\\]|\\.){24,800})"/.exec(line);
          if (!m) continue;
          let text = m[1].replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
          text = oneLine(text, 150);
          if (text && !topics.includes(text)) topics.push(text);
          break;
        }
      } catch {
        /* unreadable session is fine */
      }
    }
  }
  return {
    found: stores.some((s) => s.files > 0),
    stores,
    recentTopics: topics.slice(0, 5),
    note:
      "Read-only scan of allowlisted agent session stores: file counts, recent activity, and first user lines of a few recent uncompressed sessions. Archived zstd sessions are not opened.",
  };
}

async function probeImages(): Promise<IntegrationSource> {
  const comfy = process.env.COMFY_URL || "http://127.0.0.1:8188";
  const evidence: string[] = [];
  let status: SourceStatus = "needs-setup";
  let detail = "";
  if (await probeUrl(`${comfy.replace(/\/$/, "")}/system_stats`, 900)) {
    status = "available";
    detail = `ComfyUI reachable at ${comfy}`;
    evidence.push(`GET ${comfy}/system_stats responded`);
  } else {
    evidence.push(`ComfyUI not reachable at ${comfy}`);
    detail = "No local ComfyUI detected; press-time stock art fills every slot (set art.backend=comfy to generate illustrations).";
    status = "partial";
  }
  return { status, detail, evidence, usedBy: ["art"] };
}

export async function discoverResources(
  paperDir: string,
  config: PaperConfig,
  opts: { write?: boolean; quick?: boolean } = {},
): Promise<DiscoveryResult> {
  ensureDir(paperDir);
  const ws = workspaceRoot();
  const date = todayInTz(config.timezone);
  const cfgPath = openclawConfigPath();
  const oc = readJson<Record<string, unknown>>(cfgPath, {}) ?? {};
  const channelsObj = (oc.channels ?? {}) as Record<string, unknown>;
  const channels = Object.keys(channelsObj).filter((k) => {
    const v = channelsObj[k];
    return !(v && typeof v === "object" && (v as Record<string, unknown>).enabled === false);
  });
  const web = (oc.web ?? {}) as Record<string, unknown>;
  const toolsCfg = (oc.tools ?? {}) as Record<string, unknown>;
  const toolsWeb = (toolsCfg.web ?? {}) as Record<string, unknown>;
  const toolsWebSearch = (toolsWeb.search ?? {}) as Record<string, unknown>;
  const webSearchProvider = String(
    toolsWebSearch.provider ?? web.searchProvider ?? web.provider ?? "",
  );
  const webSearchEnabled = toolsWebSearch.enabled !== false && Boolean(webSearchProvider || web.searchProvider || web.provider);

  const files: Array<{ path: string; bytes: number; modifiedAt: string }> = [];
  for (const rel of ["USER.md", "MEMORY.md", "wiki/family.md", "wiki/people", "memory"]) {
    const p = path.join(ws, rel);
    if (!exists(p)) continue;
    try {
      const st = fs.statSync(p);
      if (st.isFile()) {
        const info = fileInfo(p);
        if (info) files.push(info);
      } else if (st.isDirectory()) {
        const count = listFiles(p).length;
        files.push({ path: p, bytes: count * 100, modifiedAt: st.mtime.toISOString() });
      }
    } catch {
      /* ignore */
    }
  }
  const userMd = exists(path.join(ws, "USER.md")) ? fs.readFileSync(path.join(ws, "USER.md"), "utf8") : "";
  const profile = parseOwnerAndHousehold(userMd);
  const mem = recentMemoryTopics(ws);

  const integrations: Record<string, IntegrationSource> = {};
  integrations.weather = {
    status: "available",
    detail: "wttr.in JSON with Open-Meteo fallback (no API key required).",
    evidence: [`location: ${config.location?.name || "(not set)"}`],
    usedBy: ["wire", "editorial"],
  };

  // calendar — only what the local wave can actually read counts as usable
  const calUsable: string[] = [];
  const calHints: string[] = [];
  const khalConfig = path.join(os.homedir(), ".config", "khal", "config");
  const khalBin = whichSync("khal");
  const calFile = resolveConfigFile(paperDir, config, "calendar");
  if (config.files.calendarCommand) calUsable.push(`calendarCommand configured`);
  if (calFile && exists(calFile)) calUsable.push(`calendar file: ${calFile}`);
  if (exists(khalConfig)) calHints.push(`khal config: ${khalConfig}`);
  if (khalBin) calHints.push(`khal binary: ${khalBin}`);
  const icsDir = path.join(os.homedir(), ".local", "share", "khal-sanitized");
  if (exists(icsDir)) {
    try {
      const n = fs.readdirSync(icsDir).length;
      calHints.push(`ICS mirror dir: ${icsDir} (${n} entries)`);
    } catch {
      /* ignore */
    }
  }
  const khalHint =
    calHints.length > 0 && calUsable.length === 0
      ? " khal is installed but is not read automatically: export an .ics, point files.calendar at it, or set files.calendarCommand."
      : "";
  integrations.calendar = {
    status: calUsable.length > 0 ? "available" : "missing",
    detail:
      calUsable.length > 0
        ? "Calendar input detected; the local wave reads calendar.json, an ICS file, or a configured command."
        : `No calendar found. Add calendar.json / calendar.ics in the paper directory, or set files.calendarCommand.${khalHint}`,
    evidence: [...calUsable, ...calHints],
    usedBy: ["local", "editorial"],
  };

  // search
  const searchEvidence: string[] = [];
  if (webSearchProvider && webSearchEnabled) searchEvidence.push(`openclaw tools.web.search.provider=${webSearchProvider}`);
  if (process.env.BRAVE_API_KEY) searchEvidence.push("BRAVE_API_KEY is set");
  const searx = process.env.SEARXNG_URL || "http://127.0.0.1:8091";
  if (!opts.quick && (await probeUrl(`${searx.replace(/\/$/, "")}/search?q=test&format=json`, 700))) {
    searchEvidence.push(`SearXNG reachable at ${searx}`);
  }
  integrations.search = {
    status: searchEvidence.length ? "available" : "partial",
    detail: searchEvidence.length
      ? "Editorial wave can search with OpenClaw's web tools."
      : "No search configured; editorial should use the agent's web_search tool or omit breaking stories.",
    evidence: searchEvidence,
    usedBy: ["editorial"],
  };

  const images = await probeImages();
  integrations.images = images;

  // delivery
  const delEvidence: string[] = [];
  if (channels.length) delEvidence.push(`channels: ${channels.join(", ")}`);
  if (config.delivery?.channel)
    delEvidence.push(`configured target: ${config.delivery.channel}${config.delivery.target ? `:${config.delivery.target}` : ""}`);
  const deliveryReady = Boolean(config.delivery?.channel && config.delivery?.target);
  integrations.delivery = {
    status: deliveryReady ? "available" : delEvidence.length ? "partial" : "needs-setup",
    detail: deliveryReady
      ? "Press wave can deliver the PNG through OpenClaw messaging."
      : "Set delivery.channel and delivery.target in paper.json so the press wave knows where to send the edition.",
    evidence: delEvidence,
    usedBy: ["press"],
  };

  integrations.todos = {
    status: exists(resolveConfigFile(paperDir, config, "todos")) ? "available" : "partial",
    detail: "Optional todos.json in the paper directory feeds a Notebook box in the paper.",
    evidence: exists(resolveConfigFile(paperDir, config, "todos")) ? ["todos file present"] : ["no todos file yet"],
    usedBy: ["local", "editorial"],
  };
  integrations.shopping = {
    status: exists(resolveConfigFile(paperDir, config, "shopping")) ? "available" : "partial",
    detail: "Optional shopping.json / holiday-planner.json feed the Notebook box.",
    evidence: exists(resolveConfigFile(paperDir, config, "shopping")) ? ["shopping file present"] : ["no shopping file yet"],
    usedBy: ["local", "editorial"],
  };
  const sessionsEnabled = Boolean(config.sessions?.scan && (config.sessions.allowedAgents ?? []).some((a) => a.trim()));
  integrations.sessions = {
    status: sessionsEnabled ? "available" : "partial",
    detail: sessionsEnabled
      ? "Allowlisted session history is scanned read-only for recent user-line topics."
      : "Session transcript scanning is disabled by default; enable sessions.scan with sessions.allowedAgents in paper.json if you want recent topics.",
    evidence: [],
    usedBy: ["discover", "editorial"],
  };

  const sessions = scanSessions(config);
  integrations.sessions.evidence = sessions.stores.map((s) => `${s.path}: ${s.files} files (${s.recent7d} in 7d)`);

  const chromium = findChromium(config.render?.chromiumPath);
  const waves: DiscoveryResult["recommendations"]["waves"] = [
    { name: "wire", schedule: config.schedule.wire, mode: "command", ready: true },
    { name: "local", schedule: config.schedule.local, mode: "command", ready: true },
    { name: "editorial", schedule: config.schedule.editorial, mode: "agent", ready: true },
    { name: "art", schedule: config.schedule.art, mode: "command", ready: config.art?.backend !== "none" },
    { name: "press", schedule: config.schedule.press, mode: "agent", ready: Boolean(chromium) },
  ];
  const notes: string[] = [];
  if (!chromium) notes.push("Chromium not found — install Chrome/Chromium or set render.chromiumPath before the press wave.");
  if (integrations.calendar.status === "missing") notes.push("Calendar source missing — add calendar.json or set files.calendarCommand.");
  if (integrations.delivery.status !== "available")
    notes.push("Delivery channel not set — set delivery.channel/target in paper.json.");

  const result: DiscoveryResult = {
    schema: "openclaw.daily-paper.sources.v1",
    generatedAt: new Date().toISOString(),
    date,
    environment: {
      platform: process.platform,
      arch: process.arch,
      hostname: os.hostname(),
      node: process.version,
      timezone: config.timezone,
      paperDir,
      workspace: ws,
      openclawConfig: cfgPath,
      gatewayConfigFound: exists(cfgPath),
      chromium,
    },
    workspace: {
      found: exists(ws),
      files,
      memoryDays: mem.memoryDays,
      recentTopics: mem.topics,
      profile,
    },
    sessions,
    integrations,
    config: { channels, webSearchProvider, deliveryConfigured: Boolean(config.delivery?.channel && config.delivery?.target) },
    recommendations: { waves, notes },
  };

  if (opts.write !== false) {
    writeJson(path.join(paperDir, config.sources ?? "sources.json"), result);
  }
  return result;
}

export function discoverySummary(result: DiscoveryResult): string[] {
  const icon = (s: SourceStatus) => (s === "available" ? "ok" : s === "partial" ? "partial" : s === "missing" ? "missing" : "needs-setup");
  const lines: string[] = [];
  lines.push(`Daily Paper discovery — ${result.date}`);
  lines.push(`Environment: ${result.environment.platform}/${result.environment.arch}, node ${result.environment.node}, tz ${result.environment.timezone}`);
  lines.push(`Workspace: ${result.workspace.found ? result.workspace.files.length + " resources, " + result.workspace.memoryDays + " memory days" : "not found"}`);
  lines.push(
    `Sessions: ${result.sessions.found ? result.sessions.stores.reduce((n, s) => n + s.files, 0) + " files across " + result.sessions.stores.length + " stores" : "none detected"}`,
  );
  for (const [name, src] of Object.entries(result.integrations)) {
    lines.push(`- ${name}: ${icon(src.status)} — ${oneLine(src.detail, 140)}`);
  }
  lines.push(`Renderer: ${result.environment.chromium ?? "chromium NOT found"}`);
  for (const n of result.recommendations.notes) lines.push(`note: ${n}`);
  return lines;
}
