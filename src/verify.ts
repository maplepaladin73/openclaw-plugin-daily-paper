import fs from "node:fs";
import path from "node:path";
import { editionPaths, resolveConfigFile, type PaperConfig } from "./config.js";
import { gatherLocal, parseHolidayPlanner, parseListItems, parseMarkdownList, routinesFor, type LocalData } from "./gather.js";
import { findChromium } from "./render.js";
import { exists, oneLine, readJson, todayInTz } from "./util.js";

export type VerifyStatus = "pass" | "warn" | "fail" | "skip";

export interface VerifyCheck {
  id: string;
  label: string;
  status: VerifyStatus;
  detail: string;
  evidence: string[];
}

export interface VerifyResult {
  schema: "openclaw.daily-paper.verify.v1";
  generatedAt: string;
  date: string;
  paperDir: string;
  ok: boolean;
  counts: { pass: number; warn: number; fail: number; skip: number };
  checks: VerifyCheck[];
  gathered: {
    localPath: string;
    calendarSource: string;
    todayEvents: number;
    horizon: number;
    todos: number;
    shopping: number;
    holidayPlanner: number;
    routines: number;
  };
  sentinel?: { text: string; found: boolean; where: string[] };
}

interface ListInfo {
  key: string;
  file: string;
  exists: boolean;
  active: string[];
  done: number;
  error?: string;
}

function readListFile(paperDir: string, config: PaperConfig, key: "todos" | "shopping"): ListInfo {
  const file = resolveConfigFile(paperDir, config, key);
  if (!file || !exists(file)) return { key, file, exists: false, active: [], done: 0 };
  try {
    const text = fs.readFileSync(file, "utf8");
    let items;
    if (file.toLowerCase().endsWith(".md")) {
      items = parseMarkdownList(text);
    } else {
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch (e) {
        return {
          key,
          file,
          exists: true,
          active: [],
          done: 0,
          error: `invalid JSON (${e instanceof Error ? e.message : String(e)})`,
        };
      }
      items = parseListItems(data);
    }
    const active = items.filter((i) => !i.done).map((i) => i.text);
    return { key, file, exists: true, active, done: items.length - active.length };
  } catch (e) {
    return {
      key,
      file,
      exists: true,
      active: [],
      done: 0,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

function sample(lines: string[], limit = 5): string[] {
  return lines.slice(0, limit).map((l) => oneLine(l, 140));
}

function listCheck(info: ListInfo, label: string, id: string): VerifyCheck {
  if (!info.file) {
    return { id, label, status: "skip", detail: `no ${info.key} file configured`, evidence: [] };
  }
  if (!info.exists) {
    return {
      id,
      label,
      status: "warn",
      detail: `no ${info.key} file yet at ${info.file} — add one if you want this source in the paper`,
      evidence: [],
    };
  }
  if (info.error) {
    return { id, label, status: "fail", detail: `${path.basename(info.file)} could not be parsed: ${info.error}`, evidence: [] };
  }
  if (!info.active.length) {
    return {
      id,
      label,
      status: "warn",
      detail: `${path.basename(info.file)} is present but has no active items (${info.done} done)`,
      evidence: [],
    };
  }
  const evidence = sample(info.active.map((t) => `• ${t}`));
  if (info.active.length > 8) {
    evidence.push(`…${info.active.length - 8} more active item(s) not shown in the paper (cap: 8)`);
  }
  return {
    id,
    label,
    status: "pass",
    detail: `${info.active.length} active item(s) from ${path.basename(info.file)}${info.done ? `, ${info.done} done` : ""}`,
    evidence,
  };
}

function contains(haystack: string, needle: string): boolean {
  return oneLine(haystack, 10_000).toLowerCase().includes(oneLine(needle, 10_000).toLowerCase());
}

function sourceLists(
  paperDir: string,
  config: PaperConfig,
  date: string,
): { planner: string[]; routines: string[] } {
  const plannerFile = resolveConfigFile(paperDir, config, "holidayPlanner");
  let planner: string[] = [];
  if (plannerFile && exists(plannerFile)) {
    planner = parseHolidayPlanner(readJson(plannerFile, null), date).map((p) => `${p.title} ${p.note ?? ""} ${(p.shopping ?? []).join(" ")}`);
  }
  const routinesFile = resolveConfigFile(paperDir, config, "routines");
  const routines = routinesFile && exists(routinesFile) ? routinesFor(date, readJson(routinesFile, null)) : [];
  return { planner, routines };
}

export async function verifySetup(opts: {
  paperDir: string;
  config: PaperConfig;
  date?: string;
  sentinel?: string;
}): Promise<VerifyResult> {
  const { paperDir, config } = opts;
  const date = opts.date || todayInTz(config.timezone);
  const local: LocalData = await gatherLocal(paperDir, config, date);
  const paths = editionPaths(paperDir, date);
  const checks: VerifyCheck[] = [];

  // Discovery map
  const sourcesFile = path.resolve(paperDir, config.sources ?? "sources.json");
  const sources = readJson<Record<string, any>>(sourcesFile, null);
  if (!sources) {
    checks.push({
      id: "discovery",
      label: "Discovery map",
      status: "warn",
      detail: `sources.json not found at ${sourcesFile} — run \`openclaw daily-paper discover\``,
      evidence: [],
    });
  } else {
    const profile = sources.workspace?.profile ?? {};
    const files = sources.workspace?.files?.length ?? 0;
    const memoryDays = sources.workspace?.memoryDays ?? 0;
    checks.push({
      id: "discovery",
      label: "Discovery map",
      status: "pass",
      detail: `sources.json generated ${sources.generatedAt ?? "unknown"} (${files} workspace resources, ${memoryDays} memory days)`,
      evidence: [
        profile.owner ? `owner: ${profile.owner}` : "",
        ...(Array.isArray(profile.household) ? profile.household.slice(0, 2).map((h: string) => `household: ${h}`) : []),
      ].filter(Boolean),
    });
  }

  // Renderer
  const chromium = findChromium(config.render?.chromiumPath);
  checks.push({
    id: "renderer",
    label: "Renderer",
    status: chromium ? "pass" : "fail",
    detail: chromium ? `Chromium found at ${chromium}` : "Chromium not found — install Chrome/Chromium or set render.chromiumPath",
    evidence: [],
  });

  // Calendar
  const calEvidence: string[] = [];
  for (const e of local.todayEvents.slice(0, 4)) calEvidence.push(`today: ${e.time ? `${e.time} ` : ""}${e.title}`);
  for (const e of local.horizon.slice(0, 4)) calEvidence.push(`${e.label}: ${e.text}`);
  if (!local.sources.calendar) {
    checks.push({
      id: "calendar",
      label: "Calendar",
      status: "fail",
      detail: "No calendar source found — add calendar.json / calendar.ics, or set files.calendarCommand",
      evidence: [],
    });
  } else if (!local.todayEvents.length && !local.horizon.length) {
    checks.push({
      id: "calendar",
      label: "Calendar",
      status: "warn",
      detail: `Calendar source is readable (${path.basename(local.sources.calendar)}) but has no events today or in the next 10 days`,
      evidence: [],
    });
  } else {
    checks.push({
      id: "calendar",
      label: "Calendar",
      status: "pass",
      detail: `${local.todayEvents.length} event(s) today, ${local.horizon.length} in the next 10 days (${path.basename(local.sources.calendar)})`,
      evidence: calEvidence,
    });
  }

  // Lists
  const todos = readListFile(paperDir, config, "todos");
  const shopping = readListFile(paperDir, config, "shopping");
  checks.push(listCheck(todos, "To-do list", "todos"));
  checks.push(listCheck(shopping, "Shopping list", "shopping"));

  // Holiday planner
  const plannerFile = resolveConfigFile(paperDir, config, "holidayPlanner");
  const plannerItems = plannerFile && exists(plannerFile) ? parseHolidayPlanner(readJson(plannerFile, null), date) : [];
  checks.push({
    id: "holidayPlanner",
    label: "Holiday planner",
    status: !plannerFile || !exists(plannerFile) ? "skip" : plannerItems.length ? "pass" : "warn",
    detail:
      !plannerFile || !exists(plannerFile)
        ? `no planner file configured${plannerFile ? ` (${plannerFile})` : ""}`
        : plannerItems.length
          ? `${plannerItems.length} upcoming planner item(s)`
          : "planner file is present but has no items in the next 60 days",
    evidence: sample(plannerItems.map((p) => `${p.date} ${p.title}${p.shopping?.length ? ` (shop: ${p.shopping.join(", ")})` : ""}`)),
  });

  // Routines
  const routinesFile = resolveConfigFile(paperDir, config, "routines");
  const routineLines = routinesFile && exists(routinesFile) ? routinesFor(date, readJson(routinesFile, null)) : [];
  checks.push({
    id: "routines",
    label: "Routines",
    status: !routinesFile || !exists(routinesFile) ? "skip" : routineLines.length ? "pass" : "warn",
    detail:
      !routinesFile || !exists(routinesFile)
        ? "no routines file configured"
        : routineLines.length
          ? `${routineLines.length} routine item(s) for this weekday`
          : "routines file is present but has no entries for this weekday",
    evidence: sample(routineLines),
  });

  // Delivery
  if (config.delivery?.channel && config.delivery?.target) {
    checks.push({
      id: "delivery",
      label: "Delivery",
      status: "pass",
      detail: `Press wave will deliver via ${config.delivery.channel}:${config.delivery.target}`,
      evidence: [],
    });
  } else {
    checks.push({
      id: "delivery",
      label: "Delivery",
      status: "warn",
      detail: "Set delivery.channel and delivery.target in paper.json so the press wave knows where to send the edition",
      evidence: [],
    });
  }

  // Sentinel acceptance test
  let sentinelResult: VerifyResult["sentinel"];
  if (opts.sentinel?.trim()) {
    const text = opts.sentinel.trim();
    const buckets: Array<{ where: string; values: string[] }> = [
      { where: "today's calendar", values: local.todayEvents.map((e) => `${e.time ?? ""} ${e.title}`) },
      { where: "upcoming calendar", values: local.horizon.map((e) => `${e.label} ${e.text}`) },
      { where: "to-do list", values: local.todos.map((e) => `${e.label ?? ""} ${e.text}`) },
      { where: "shopping list", values: local.shopping.map((e) => e.text) },
      { where: "holiday planner", values: local.holidayPlanner.map((e) => `${e.label} ${e.text}`) },
      { where: "run sheet", values: local.runSheet },
    ];
    const where: string[] = [];
    const evidence: string[] = [];
    for (const b of buckets) {
      const hits = b.values.filter((v) => contains(v, text));
      if (hits.length) {
        where.push(b.where);
        evidence.push(...hits.slice(0, 2).map((h) => `${b.where}: ${oneLine(h, 140)}`));
      }
    }
    // Also confirm whether an existing edition content file picked it up.
    if (exists(paths.content)) {
      try {
        const contentText = fs.readFileSync(paths.content, "utf8");
        if (contains(contentText, text)) {
          where.push("edition content");
          evidence.push(`${path.basename(paths.content)} contains it`);
        }
      } catch {
        /* ignore */
      }
    }
    if (where.length) {
      sentinelResult = { text, found: true, where };
      checks.push({
        id: "sentinel",
        label: "Sentinel item",
        status: "pass",
        detail: `"${text}" was picked up in: ${where.join(", ")}`,
        evidence,
      });
    } else {
      // Explain whether it exists in a source but did not make it through the local gather.
      const lists = sourceLists(paperDir, config, date);
      const sourceHit: string[] = [];
      if (todos.active.some((t) => contains(t, text))) sourceHit.push("todos file (beyond the first 8 active items)");
      if (shopping.active.some((t) => contains(t, text))) sourceHit.push("shopping file (beyond the first 8 active items)");
      if (lists.planner.some((p) => contains(p, text))) sourceHit.push("holiday planner (outside the next 60 days)");
      if (lists.routines.some((r) => contains(r, text))) sourceHit.push("routines file (not for this weekday)");
      if (local.sources.calendar && exists(local.sources.calendar)) {
        try {
          if (contains(fs.readFileSync(local.sources.calendar, "utf8"), text)) sourceHit.push("calendar file (outside today + 10 days)");
        } catch {
          /* ignore */
        }
      }
      sentinelResult = { text, found: false, where: sourceHit };
      checks.push({
        id: "sentinel",
        label: "Sentinel item",
        status: "fail",
        detail: sourceHit.length
          ? `"${text}" is in the source but did not reach the gathered paper data: ${sourceHit.join(", ")}`
          : `"${text}" was not found in the configured sources or gathered data`,
        evidence: sourceHit.length ? [] : ["Add it to today's to-do list or today's calendar, then run verify again."],
      });
    }
  }

  const counts = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const c of checks) counts[c.status] += 1;

  return {
    schema: "openclaw.daily-paper.verify.v1",
    generatedAt: new Date().toISOString(),
    date,
    paperDir,
    ok: counts.fail === 0,
    counts,
    checks,
    gathered: {
      localPath: paths.local,
      calendarSource: local.sources.calendar,
      todayEvents: local.todayEvents.length,
      horizon: local.horizon.length,
      todos: local.todos.length,
      shopping: local.shopping.length,
      holidayPlanner: local.holidayPlanner.length,
      routines: routineLines.length,
    },
    sentinel: sentinelResult,
  };
}

export function verifySummary(result: VerifyResult): string[] {
  const tag: Record<VerifyStatus, string> = { pass: "PASS", warn: "WARN", fail: "FAIL", skip: "SKIP" };
  const lines: string[] = [];
  lines.push(`Daily Paper setup check — ${result.date} — ${result.paperDir}`);
  for (const c of result.checks) {
    lines.push(`${tag[c.status]} ${c.label} — ${c.detail}`);
    for (const e of c.evidence) lines.push(`     ${e}`);
  }
  lines.push(
    `Result: ${result.counts.pass} passed, ${result.counts.warn} warning(s), ${result.counts.fail} failed${result.counts.skip ? `, ${result.counts.skip} skipped` : ""}.`,
  );
  lines.push(`Gathered data: ${result.gathered.localPath}`);
  return lines;
}
