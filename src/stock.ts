import fs from "node:fs";
import path from "node:path";
import { editionPaths, type PaperConfig } from "./config.js";
import { loadEditionContent, saveEditionContent } from "./edition.js";
import { ensureDir, exists, packageAsset, readJson } from "./util.js";

/**
 * Bundled stock image library. Used when no image generator is available (or a
 * slot failed / was left empty): the press keeps its newspaper look instead of
 * showing an empty hero or text-only columns. Images live in assets/stock/ and
 * are generated with the same Krea 2 house style as commissioned art.
 */
export type StockKind = "hero" | "story" | "outing" | "doodle";
export type Season = "winter" | "spring" | "summer" | "autumn" | "any";

export interface StockEntry {
  id: string;
  file: string;
  kind: StockKind;
  title: string;
  tags: string[];
  seasons: Season[];
  holidays?: string[];
  credit?: string;
}

export function stockDir(): string {
  return packageAsset("assets", "stock");
}

export function loadStock(): StockEntry[] {
  const index = readJson<{ images?: StockEntry[] }>(path.join(stockDir(), "index.json"), null);
  if (!index || !Array.isArray(index.images)) return [];
  return index.images.filter((e) => e && e.id && e.file && e.kind && exists(path.join(stockDir(), e.file)));
}

export function seasonForDate(date: string): Season {
  const m = Number(String(date).slice(5, 7));
  if (!m || m < 1 || m > 12) return "any";
  if (m === 12 || m <= 2) return "winter";
  if (m <= 5) return "spring";
  if (m <= 8) return "summer";
  return "autumn";
}

const HOLIDAY_TAGS: Record<string, string[]> = {
  hanukkah: ["hanukkah", "chanukah", "menorah", "dreidel", "latke", "gelt"],
  shabbat: ["shabbat", "shabbos", "challah", "kiddush", "friday night"],
  passover: ["passover", "pesach", "seder", "matzah"],
  "rosh-hashanah": ["rosh hashanah", "shofar", "apples and honey"],
  sukkot: ["sukkot", "sukkah", "lulav", "etrog"],
  "new-year": ["new year", "midnight", "fireworks", "countdown"],
  christmas: ["christmas", "christmas eve", "santa", "reindeer", "nativity", "christmas tree", "carol", "caroling", "stocking", "ornament", "gingerbread", "holly", "tree farm"],
  kwanzaa: ["kwanzaa", "kinara", "mkeka", "unity cup", "karamu", "harvest feast", "seven candles"],
  thanksgiving: ["thanksgiving", "turkey", "harvest"],
  "valentines": ["valentine"],
  spring: ["easter", "spring", "blossom", "passover"],
  summer: ["summer", "beach", "lake", "vacation"],
  autumn: ["autumn", "fall", "harvest", "leaves", "pumpkin"],
};

export function holidayHints(text: string): string[] {
  const lower = text.toLowerCase();
  const out: string[] = [];
  for (const [holiday, words] of Object.entries(HOLIDAY_TAGS)) {
    if (words.some((w) => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(lower))) {
      out.push(holiday);
    }
  }
  return out;
}

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? []).filter((w) => !STOP.has(w));
}

const STOP = new Set([
  "the", "and", "with", "from", "that", "this", "into", "over", "under", "near", "around", "their", "there", "where",
  "for", "are", "was", "were", "has", "have", "had", "not", "but", "its", "his", "her", "she", "him", "they", "them",
  "small", "little", "quiet", "warm", "soft", "fresh", "some", "one", "two", "three", "four", "very", "scene", "image",
]);

/**
 * Score one stock tag against the query. Tags match whole words (or a short
 * inflection of a word: "snow" matches "snowy", "sled" matches "sledding"),
 * never arbitrary substrings — otherwise "tree" matches "street" and a plain
 * winter scene picks Christmas art.
 */
function tagScore(tag: string, query: string, words: Set<string>): number {
  const t = tag.toLowerCase().trim();
  if (!t) return 0;
  if (t.includes(" ")) {
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`).test(query) ? 5 : 0;
  }
  if (words.has(t)) return 3;
  for (const w of words) {
    if (w.length > t.length && w.length <= t.length + 4 && w.startsWith(t)) return 2;
  }
  return 0;
}

/** A holiday-tagged image loses this much unless the query hints at that holiday. */
const HOLIDAY_MISMATCH_PENALTY = 6;

function scoreEntry(entry: StockEntry, query: string, season: Season, holidays: string[]): number {
  const q = query.toLowerCase();
  const words = new Set(tokenize(query));
  let score = 0;
  for (const tag of entry.tags ?? []) {
    score += tagScore(tag, q, words);
  }
  for (const h of entry.holidays ?? []) {
    if (holidays.includes(h.toLowerCase())) score += 6;
  }
  if (entry.seasons?.includes(season)) score += 1.5;
  if (entry.seasons?.includes("any")) score += 0.5;
  if (entry.holidays?.length && !entry.holidays.some((h) => holidays.includes(h.toLowerCase()))) {
    score -= HOLIDAY_MISMATCH_PENALTY;
  }
  return score;
}

export function pickStock(opts: {
  kind: StockKind;
  query: string;
  date: string;
  stock?: StockEntry[];
  used?: Set<string>;
  exclude?: string[];
}): StockEntry | null {
  const all = (opts.stock ?? loadStock()).filter((e) => e.kind === opts.kind);
  if (!all.length) return null;
  const season = seasonForDate(opts.date);
  const holidays = holidayHints(opts.query);
  const exclude = new Set(opts.exclude ?? []);
  const candidates = all
    .map((entry) => ({ entry, score: scoreEntry(entry, opts.query, season, holidays) - (opts.used?.has(entry.id) ? 1.5 : 0) }))
    .filter((c) => !exclude.has(c.entry.id));
  candidates.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
  const best = candidates[0];
  if (!best) return null;
  // If nothing matched at all, still return a seasonal/generic image for visual continuity.
  return best.entry;
}

function boxText(content: any): string {
  return (content?.boxes ?? [])
    .flatMap((b: any) => [b.title, ...(b.items ?? []).map((it: any) => `${it.label ?? ""} ${it.text ?? ""}`)])
    .filter(Boolean)
    .join(" ");
}

function queryForHero(content: any): string {
  const bits = [content?.art_prompts?.hero, content?.hero?.headline, content?.hero?.tag, content?.hero?.badge, boxText(content)];
  return bits.filter(Boolean).join(" ").slice(0, 600);
}

function copyStock(entry: StockEntry, editionDir: string): string {
  const artDir = path.join(editionDir, "art");
  ensureDir(artDir);
  const base = path.basename(entry.file);
  const rel = path.posix.join("art", base);
  const dest = path.join(artDir, base);
  const src = path.join(stockDir(), entry.file);
  if (!exists(dest)) fs.copyFileSync(src, dest);
  return rel;
}

export interface StockApplyResult {
  applied: { slot: string; id: string; file: string }[];
  content: any;
  changed: boolean;
}

/** Fill missing/broken image slots in a content object from the stock library. */
export function applyStockImages(opts: {
  paperDir: string;
  date: string;
  config: PaperConfig;
  content?: any;
  save?: boolean;
}): StockApplyResult {
  const { paperDir, date, config } = opts;
  const paths = editionPaths(paperDir, date);
  const content = opts.content ?? loadEditionContent(paperDir, date).content;
  const result: StockApplyResult = { applied: [], content, changed: false };
  if (!content) return result;
  if (config.art?.stockFallback === false) return result;
  const stock = loadStock();
  if (!stock.length) return result;
  const used = new Set<string>();
  const ok = (rel: string | undefined) => Boolean(rel && exists(path.resolve(paths.dir, rel)));

  // Hero
  if (!ok(content.hero_image)) {
    const entry = pickStock({ kind: "hero", query: queryForHero(content), date, stock, used });
    if (entry) {
      used.add(entry.id);
      content.hero_image = copyStock(entry, paths.dir);
      result.applied.push({ slot: "hero", id: entry.id, file: entry.file });
    }
  }

  // Stories
  const stories: any[] = Array.isArray(content.stories) ? content.stories : [];
  const storyPrompts: string[] = content.art_prompts?.stories ?? [];
  for (let i = 0; i < stories.length; i++) {
    if (ok(stories[i].image)) continue;
    const query = [storyPrompts[i], stories[i].headline, stories[i].kicker, stories[i].body].filter(Boolean).join(" ").slice(0, 400);
    const entry = pickStock({ kind: "story", query, date, stock, used });
    if (entry) {
      used.add(entry.id);
      stories[i].image = copyStock(entry, paths.dir);
      result.applied.push({ slot: `story[${i}]`, id: entry.id, file: entry.file });
    }
  }

  // Outings
  const outings: any[] = Array.isArray(content.outings) ? content.outings : [];
  const outingPrompts: string[] = content.art_prompts?.outings ?? [];
  for (let i = 0; i < outings.length; i++) {
    if (ok(outings[i].image)) continue;
    const query = [outingPrompts[i], outings[i].title, outings[i].body, outings[i].when].filter(Boolean).join(" ").slice(0, 400);
    const entry = pickStock({ kind: "outing", query, date, stock, used });
    if (entry) {
      used.add(entry.id);
      outings[i].image = copyStock(entry, paths.dir);
      result.applied.push({ slot: `outing[${i}]`, id: entry.id, file: entry.file });
    }
  }

  // Doodles: fill missing ones; add two stock doodles when none exist at all.
  if (config.sections?.doodles !== false) {
    const existing: any[] = Array.isArray(content.doodles) ? content.doodles : [];
    const prompts: string[] = content.art_prompts?.doodles ?? [];
    const need = existing.length ? existing.length : Math.min(2, Math.max(prompts.length, 2));
    const next: any[] = existing.slice(0, 4);
    for (let i = 0; i < need; i++) {
      if (next[i] && ok(next[i].image)) continue;
      const query = [prompts[i], content.hero?.headline, boxText(content)].filter(Boolean).join(" ").slice(0, 400);
      const entry = pickStock({ kind: "doodle", query, date, stock, used });
      if (!entry) break;
      used.add(entry.id);
      const rel = copyStock(entry, paths.dir);
      if (next[i]) {
        next[i].image = rel;
        if (!next[i].caption) next[i].caption = "From the Art Desk";
      } else {
        next.push({ image: rel, caption: "From the Art Desk" });
      }
      result.applied.push({ slot: `doodle[${i}]`, id: entry.id, file: entry.file });
    }
    if (next.length && (result.applied.some((a) => a.slot.startsWith("doodle")) || existing.length === 0)) {
      content.doodles = next;
    }
  }

  result.changed = result.applied.length > 0;
  if (result.changed && opts.save) {
    try {
      saveEditionContent(paperDir, date, content);
    } catch {
      /* keep rendering with the applied images even if validation complains */
    }
  }
  return result;
}

export function stockSummary(): { count: number; byKind: Record<string, number>; holidays: string[] } {
  const all = loadStock();
  const byKind: Record<string, number> = {};
  const holidays = new Set<string>();
  for (const e of all) {
    byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
    for (const h of e.holidays ?? []) holidays.add(h);
  }
  return { count: all.length, byKind, holidays: [...holidays].sort() };
}
