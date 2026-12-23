import fs from "node:fs";
import path from "node:path";
import type { PaperConfig, PaperLocation } from "./config.js";
import { editionPaths, resolveConfigFile } from "./config.js";
import type { WireData, WeatherNow } from "./render.js";
import {
  daysBetween,
  ensureDir,
  exists,
  fetchJson,
  oneLine,
  parseDateOnly,
  readJson,
  runCommand,
  writeJson,
} from "./util.js";

const WMO: Record<number, string> = {
  0: "clear",
  1: "mainly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "rime fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "rain showers",
  81: "rain showers",
  82: "heavy showers",
  85: "snow showers",
  86: "heavy snow showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with hail",
};

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

function compass(deg: number): string {
  const i = Math.round(((deg % 360) / 22.5)) % 16;
  return COMPASS[i] ?? "";
}

export async function fetchWttr(location: PaperLocation): Promise<WeatherNow | null> {
  const q = encodeURIComponent(location.name || location.region || "Home");
  const res = await fetchJson<any>(`https://wttr.in/${q}?format=j1`, { timeoutMs: 9000 });
  if (!res.ok || !res.data) return null;
  try {
    const cur = res.data.current_condition?.[0];
    const day = res.data.weather?.[0];
    if (!cur) return null;
    return {
      name: location.name || q,
      tempC: String(cur.temp_C ?? ""),
      desc: String(cur.weatherDesc?.[0]?.value ?? "").toLowerCase(),
      wind: `wind ${cur.winddir16Point ?? ""} ${cur.windspeedKmph ?? ""} km/h`.replace(/\s+/g, " ").trim(),
      todayHi: String(day?.maxtempC ?? ""),
      todayLo: String(day?.mintempC ?? ""),
      source: "wttr.in",
    };
  } catch {
    return null;
  }
}

export async function fetchOpenMeteo(location: PaperLocation): Promise<WeatherNow | null> {
  if (location.lat == null || location.lon == null) return null;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${location.lat}&longitude=${location.lon}` +
    `&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m&daily=temperature_2m_max,temperature_2m_min` +
    `&timezone=auto&forecast_days=1`;
  const res = await fetchJson<any>(url, { timeoutMs: 9000 });
  if (!res.ok || !res.data?.current) return null;
  try {
    const cur = res.data.current;
    const day = res.data.daily ?? {};
    const code = Number(cur.weather_code);
    const wind = `${compass(Number(cur.wind_direction_10m ?? 0))} ${Math.round(Number(cur.wind_speed_10m ?? 0))} km/h`;
    return {
      name: location.name,
      tempC: String(Math.round(Number(cur.temperature_2m))),
      desc: WMO[code] ?? "weather",
      wind: `wind ${wind}`,
      todayHi: String(Math.round(Number(day.temperature_2m_max?.[0] ?? ""))),
      todayLo: String(Math.round(Number(day.temperature_2m_min?.[0] ?? ""))),
      source: "open-meteo",
    };
  } catch {
    return null;
  }
}

export async function gatherWeather(locations: PaperLocation[]): Promise<{ weather: WeatherNow[]; notes: string[] }> {
  const weather: WeatherNow[] = [];
  const notes: string[] = [];
  for (const loc of locations) {
    if (!loc || !loc.name) continue;
    let w = await fetchWttr(loc);
    if (!w) w = await fetchOpenMeteo(loc);
    if (w) weather.push(w);
    else notes.push(`weather unavailable for ${loc.name}`);
  }
  return { weather, notes };
}

export async function gatherWire(paperDir: string, config: PaperConfig, date: string): Promise<WireData> {
  const paths = editionPaths(paperDir, date);
  ensureDir(paths.dir);
  const locations = [config.location, ...(config.extraLocations ?? [])].filter(Boolean) as PaperLocation[];
  const { weather, notes } = await gatherWeather(locations);
  const wire: WireData = {
    date,
    fetchedAt: new Date().toISOString(),
    weather,
    notes,
  };
  writeJson(paths.wire, wire);
  return wire;
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export interface CalEvent {
  date: string; // YYYY-MM-DD
  time?: string;
  title: string;
  allDay?: boolean;
  source?: string;
}

function normalizeTime(v: unknown): string | undefined {
  if (!v) return undefined;
  const s = String(v).trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return s ? oneLine(s, 20) : undefined;
  const h = Number(m[1]);
  const min = m[2];
  const ampm = h >= 12 ? "p.m." : "a.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min} ${ampm}`;
}

function dateOnly(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const compact = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

export function parseCalendarJson(data: unknown): CalEvent[] {
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as any).events)
      ? (data as any).events
      : [];
  const events: CalEvent[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const date = dateOnly(r.date ?? r.start ?? r.dtstart ?? r.dtStart);
    const title = String(r.title ?? r.summary ?? r.text ?? "").trim();
    if (!date || !title) continue;
    events.push({
      date,
      time: normalizeTime(r.time ?? r.startTime ?? r.when),
      title: oneLine(title, 140),
      allDay: Boolean(r.allDay),
    });
  }
  events.sort((a, b) => (a.date === b.date ? (a.time ?? "").localeCompare(b.time ?? "") : a.date.localeCompare(b.date)));
  return events;
}

export function parseIcs(text: string): CalEvent[] {
  const events: CalEvent[] = [];
  const blocks = text.split(/BEGIN:VEVENT/i).slice(1);
  for (const block of blocks) {
    const end = block.search(/END:VEVENT/i);
    const b = end >= 0 ? block.slice(0, end) : block;
    const unfold = b.replace(/\r?\n[ \t]/g, "");
    const get = (name: string) => {
      const m = new RegExp(`^${name}[^:]*:(.*)$`, "im").exec(unfold);
      return m ? m[1].trim() : "";
    };
    const dtstart = get("DTSTART");
    const summary = get("SUMMARY").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/gi, " ").trim();
    const date = dateOnly(dtstart);
    if (!date || !summary) continue;
    const hasTime = /T\d{4}/.test(dtstart);
    const time = hasTime ? normalizeTime(`${dtstart.slice(9, 11)}:${dtstart.slice(11, 13)}`) : undefined;
    events.push({ date, time, title: oneLine(summary, 140), allDay: !hasTime });
  }
  events.sort((a, b) => (a.date === b.date ? (a.time ?? "").localeCompare(b.time ?? "") : a.date.localeCompare(b.date)));
  return events;
}

async function readCalendar(paperDir: string, config: PaperConfig, date: string): Promise<{ events: CalEvent[]; source: string }> {
  const calFile = resolveConfigFile(paperDir, config, "calendar");
  if (calFile && exists(calFile)) {
    const text = fs.readFileSync(calFile, "utf8");
    if (calFile.toLowerCase().endsWith(".ics")) return { events: parseIcs(text), source: calFile };
    const parsed = readJson(calFile, null);
    if (parsed) return { events: parseCalendarJson(parsed), source: calFile };
    try {
      return { events: parseCalendarJson(JSON.parse(text)), source: calFile };
    } catch {
      /* fall through */
    }
  }
  if (config.files.calendarCommand) {
    const r = await runCommand("bash", ["-lc", config.files.calendarCommand], { cwd: paperDir, timeoutMs: 25_000 });
    if (r.code === 0) {
      const lines = r.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const events: CalEvent[] = [];
      for (const line of lines) {
        const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})?(.*)$/.exec(line);
        if (m) events.push({ date: m[1], time: normalizeTime(m[2]), title: oneLine(m[3].replace(/^[-: ]+/, ""), 140) });
        else if (/today|tomorrow/i.test(line)) events.push({ date, title: oneLine(line, 140), time: undefined });
      }
      return { events, source: `command:${config.files.calendarCommand}` };
    }
  }
  return { events: [], source: "" };
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export interface TodoItem {
  text: string;
  due?: string;
  done?: boolean;
}

export function parseListItems(data: unknown): TodoItem[] {
  let list: unknown[] = [];
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    if (Array.isArray(o.items)) list = o.items;
    else if (Array.isArray(o.todos)) list = o.todos;
    else if (Array.isArray(o.shopping)) list = o.shopping;
  }
  const items: TodoItem[] = [];
  for (const raw of list) {
    if (typeof raw === "string") {
      const text = raw.trim();
      if (text) items.push({ text: oneLine(text, 200), due: undefined, done: false });
      continue;
    }
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const text = String(r.text ?? r.title ?? r.item ?? "").trim();
    if (!text) continue;
    items.push({
      text: oneLine(text, 200),
      due: r.due ? dateOnly(r.due) ?? undefined : undefined,
      done: Boolean(r.done),
    });
  }
  return items;
}

export function parseMarkdownList(text: string): TodoItem[] {
  return text
    .split(/\r?\n/)
    .map((l) => /^\s*[-*]\s+(?:\[[ xX]\]\s*)?(.*)$/.exec(l)?.[1]?.trim() ?? "")
    .filter(Boolean)
    .map((t) => ({ text: oneLine(t, 200) }));
}

function loadList(paperDir: string, config: PaperConfig, key: "todos" | "shopping"): TodoItem[] {
  const file = resolveConfigFile(paperDir, config, key);
  if (!file || !exists(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  if (file.toLowerCase().endsWith(".md")) return parseMarkdownList(text);
  try {
    return parseListItems(JSON.parse(text));
  } catch {
    return [];
  }
}

export interface PlannerItem {
  date: string;
  title: string;
  note?: string;
  shopping?: string[];
  daysAway?: number;
}

export function parseHolidayPlanner(data: unknown, today: string): PlannerItem[] {
  if (!data || typeof data !== "object") return [];
  const o = data as Record<string, unknown>;
  const list = Array.isArray(data) ? (data as unknown[]) : Array.isArray(o.items) ? (o.items as unknown[]) : [];
  const out: PlannerItem[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const date = dateOnly(r.date ?? r.when);
    const title = String(r.title ?? r.name ?? "").trim();
    if (!date || !title) continue;
    const shopping = Array.isArray(r.shopping)
      ? (r.shopping as unknown[]).map((s) => oneLine(s, 120)).filter(Boolean)
      : [];
    out.push({
      date,
      title: oneLine(title, 120),
      note: r.note ? oneLine(r.note, 200) : undefined,
      shopping,
      daysAway: daysBetween(today, date),
    });
  }
  return out.filter((p) => (p.daysAway ?? 0) >= 0 && (p.daysAway ?? 0) <= 60).sort((a, b) => a.date.localeCompare(b.date));
}

export interface RoutinesData {
  [key: string]: string[];
}

function weekdayName(date: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(parseDateOnly(date)).toLowerCase();
}

export function routinesFor(date: string, data: RoutinesData | null): string[] {
  if (!data) return [];
  const dayName = weekdayName(date);
  const jsDay = String(parseDateOnly(date).getUTCDay());
  const raw = data[dayName] ?? data[jsDay] ?? (data.weekday && data.weekend ? (/saturday|sunday/.test(dayName) ? data.weekend : data.weekday) : []);
  return Array.isArray(raw) ? raw.map((x) => oneLine(x, 140)).filter(Boolean) : [];
}

export interface LocalData {
  date: string;
  generatedAt: string;
  todayEvents: Array<{ time?: string; title: string }>;
  runSheet: string[];
  horizon: Array<{ label: string; text: string }>;
  todos: Array<{ label?: string; text: string }>;
  shopping: Array<{ label?: string; text: string }>;
  holidayPlanner: Array<{ label: string; text: string }>;
  notes: string[];
  sources: { calendar: string };
}

function fmtClock(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function fmtEventLabel(e: CalEvent): string {
  const d = e.date;
  const shortDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(parseDateOnly(d));
  return e.time ? `${shortDay} ${e.time}` : shortDay;
}

export async function gatherLocal(paperDir: string, config: PaperConfig, date: string): Promise<LocalData> {
  const paths = editionPaths(paperDir, date);
  ensureDir(paths.dir);
  const notes: string[] = [];
  const cal = await readCalendar(paperDir, config, date);
  if (!cal.source) notes.push("no calendar source found");
  const maxDate = new Date(parseDateOnly(date).getTime() + 10 * 86_400_000).toISOString().slice(0, 10);
  const upcoming = cal.events.filter((e) => e.date >= date && e.date <= maxDate);
  const todayEvents = upcoming
    .filter((e) => e.date === date)
    .map((e) => ({ time: e.time, title: e.title }))
    .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));

  let routinesData: RoutinesData | null = null;
  const routinesFile = resolveConfigFile(paperDir, config, "routines");
  if (routinesFile && exists(routinesFile)) {
    routinesData = readJson<RoutinesData>(routinesFile, null);
  }
  const routineLines = routinesFor(date, routinesData);
  const runSheet: string[] = [...routineLines];
  for (const e of todayEvents) {
    const line = e.time ? `${e.time} ${e.title}` : e.title;
    if (!runSheet.some((r) => r.includes(e.title))) runSheet.push(line);
  }

  // Schedule accommodations (Rob, 2026-12-23). A run sheet of back-to-back
  // appointments is a work order; the OT guidance this feature is built around is
  // a short break after every hour of sustained work, plus two deliberate pauses
  // a day. Applied here, deterministically, so the editorial model cannot omit it.
  const RANGE_RE = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})\s+(.*)$/;
  const toMin = (hh: string, mm: string) => Number(hh) * 60 + Number(mm);
  type Span = { start: number; end: number; title: string; text: string };
  const spans: Span[] = [];
  const untimed: string[] = [];
  for (const line of runSheet) {
    const m = RANGE_RE.exec(line);
    if (m) spans.push({ start: toMin(m[1], m[2]), end: toMin(m[3], m[4]), title: m[5], text: line });
    else {
      const single = /^(\d{2}):(\d{2})\s+(.*)$/.exec(line);
      if (single) {
        const st = toMin(single[1], single[2]);
        spans.push({ start: st, end: st, title: single[3], text: line });
      } else untimed.push(line);
    }
  }
  const BREAK = "\u2014 5-minute break \u2014 stand up, water, look out a window";
  const out: string[] = [...untimed];
  for (const sp of spans) {
    const length = sp.end - sp.start;
    if (length < 90) {
      out.push(sp.text);
      continue;
    }
    const inside = spans.filter(
      (o) => o !== sp && o.start < sp.end && o.end > sp.start && o.start >= sp.start && o.end <= sp.end,
    );
    if (inside.length) {
      // Interrupted block: do not invent sub-blocks that contradict the calendar.
      out.push(sp.text);
      out.push(
        `\u2014 note \u2014 ${inside.length} appointment${inside.length === 1 ? "" : "s"} ` +
          `fall${inside.length === 1 ? "s" : ""} inside this block; work around ` +
          `${inside.length === 1 ? "it" : "them"}`,
      );
      continue;
    }
    // Free block: hourly segments separated by a real break.
    let cur = sp.start;
    const cuts: number[] = [];
    for (let c = sp.start + 60; c <= sp.end - 15; c += 60) cuts.push(c);
    if (!cuts.length) {
      out.push(sp.text);
      continue;
    }
    for (const c of cuts) {
      out.push(`${fmtClock(cur)}-${fmtClock(c)} ${sp.title}`);
      out.push(BREAK);
      cur = c + 5;
    }
    const endPadded = sp.end + 5 * cuts.length;
    out.push(`${fmtClock(cur)}-${fmtClock(endPadded)} ${sp.title}`);
  }
  if (!out.length) notes.push("run sheet is empty");

  const horizon: Array<{ label: string; text: string }> = upcoming
    .filter((e) => e.date > date)
    .slice(0, 6)
    .map((e) => ({ label: fmtEventLabel(e), text: e.title }));

  const todosRaw = loadList(paperDir, config, "todos").filter((t) => !t.done);
  const todos = todosRaw.slice(0, 8).map((t) => {
    if (!t.due) return { text: t.text };
    const days = daysBetween(date, t.due);
    const label = days < 0 ? "Overdue" : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days}d`;
    return { label, text: t.text };
  });

  const shoppingRaw = loadList(paperDir, config, "shopping").filter((t) => !t.done);
  const shopping = shoppingRaw.slice(0, 8).map((t) => ({ text: t.text }));

  let holidayPlanner: Array<{ label: string; text: string }> = [];
  const plannerFile = resolveConfigFile(paperDir, config, "holidayPlanner");
  if (plannerFile && exists(plannerFile)) {
    const planner = parseHolidayPlanner(readJson(plannerFile, null), date).slice(0, 5);
    holidayPlanner = planner.map((p) => {
      const when = p.daysAway === 0 ? "Today" : p.daysAway === 1 ? "Tomorrow" : `in ${p.daysAway} days`;
      const parts = [p.note, p.shopping?.length ? `shop: ${p.shopping.slice(0, 4).join(", ")}` : ""].filter(Boolean);
      return { label: `${p.date.slice(5)} ${p.title} (${when})`, text: parts.join(" · ") };
    });
  }

  const local: LocalData = {
    date,
    generatedAt: new Date().toISOString(),
    todayEvents,
    runSheet,
    horizon,
    todos,
    shopping,
    holidayPlanner,
    notes,
    sources: { calendar: cal.source },
  };
  writeJson(paths.local, local);
  return local;
}
