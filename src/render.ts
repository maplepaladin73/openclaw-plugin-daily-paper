import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { PaperConfig } from "./config.js";
import type { BoxContent, BoxItem, EditionContent } from "./content.js";
import { normalizeBoxItems } from "./content.js";
import {
  ensureDir,
  escapeHtml,
  exists,
  fileToDataUri,
  formatLongDate,
  oneLine,
  packageAsset,
  resolveFrom,
  runCommand,
  todayInTz,
} from "./util.js";

export interface WeatherNow {
  name?: string;
  tempC?: string;
  desc?: string;
  wind?: string;
  todayHi?: string;
  todayLo?: string;
  source?: string;
}

export interface WireData {
  date?: string;
  fetchedAt?: string;
  weather?: WeatherNow[];
  notes?: string[];
}

export interface RenderResult {
  html: string;
  warnings: string[];
}

const RAIL_COLORS = ["coral", "green", "purple", "cream"] as const;

function esc(v: unknown): string {
  return escapeHtml(v);
}

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function sniffImageMime(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 6 && (buf.subarray(0, 6).toString("ascii") === "GIF87a" || buf.subarray(0, 6).toString("ascii") === "GIF89a")) {
    return "image/gif";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

function insideDir(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function imageOrNull(p: string | undefined, baseDir: string, warnings: string[], label: string): string | null {
  if (!p) return null;
  const clean = typeof p === "string" ? p.trim() : "";
  if (!clean || clean.includes("\0") || clean.startsWith("~") || path.isAbsolute(clean) || clean.includes("\\")) {
    warnings.push(`${label}: image path must be a relative path inside the edition (${p})`);
    return null;
  }
  if (clean.split("/").some((seg) => seg === "..")) {
    warnings.push(`${label}: image path must stay inside the edition (${p})`);
    return null;
  }
  let root: string;
  let real: string;
  try {
    root = fs.realpathSync(baseDir);
    real = fs.realpathSync(path.resolve(baseDir, clean));
  } catch {
    warnings.push(`${label}: image not found (${p})`);
    return null;
  }
  if (!insideDir(root, real)) {
    warnings.push(`${label}: image path escapes the edition directory (${p})`);
    return null;
  }
  try {
    const st = fs.statSync(real);
    if (!st.isFile()) {
      warnings.push(`${label}: image is not a regular file (${p})`);
      return null;
    }
    if (st.size > MAX_IMAGE_BYTES) {
      warnings.push(`${label}: image is larger than ${MAX_IMAGE_BYTES} bytes (${p})`);
      return null;
    }
    const buf = fs.readFileSync(real);
    const mime = sniffImageMime(buf);
    if (!mime) {
      warnings.push(`${label}: unsupported or invalid image file (${p})`);
      return null;
    }
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch (err) {
    warnings.push(`${label}: image unreadable (${p}): ${String(err)}`);
    return null;
  }
}

function normalizeBoxes(content: EditionContent): BoxContent[] {
  const boxes: BoxContent[] = [];
  if (Array.isArray(content.boxes)) {
    for (const b of content.boxes) {
      if (!b || typeof b !== "object") continue;
      const items = normalizeBoxItems(b.items);
      if (items.length) boxes.push({ title: String(b.title), items });
    }
  }
  return boxes;
}

function itemHtml(item: BoxItem): string {
  const label = item.label ? `<b>${esc(item.label)}</b> ` : "";
  return `<li>${label}${esc(item.text)}</li>`;
}

export function buildEditionHtml(
  content: EditionContent,
  config: PaperConfig,
  date: string,
  wire: WireData | null,
  opts: { baseDir: string; theme?: "classic" | "modern" },
): RenderResult {
  const warnings: string[] = [];
  const width = Math.max(1000, config.render?.width ?? 1400);
  const heroImg = imageOrNull(content.hero_image, opts.baseDir, warnings, "hero_image");
  const defaultHero = packageAsset("assets", "sample", "hero-default.svg");
  const heroSrc = heroImg ?? (exists(defaultHero) ? fileToDataUri(defaultHero) : null);
  const weather = wire?.weather?.[0];
  const city = weather?.name || config.location?.name || "";
  const temp = weather?.tempC ? `${esc(weather.tempC)}°C` : "—°C";
  const metaLine = weather
    ? `${esc(weather.desc ?? "")}${weather.desc && weather.wind ? " · " : ""}${esc(weather.wind ?? "")}<br>today ${esc(weather.todayLo ?? "?")} → ${esc(weather.todayHi ?? "?")}°C`
    : "weather not gathered — run the wire wave";

  const railTiles = (content.rail ?? [])
    .slice(0, 4)
    .map((tile, i) => {
      const color = (tile.color && ["coral", "green", "purple", "gold", "cream", "teal"].includes(tile.color)
        ? tile.color
        : RAIL_COLORS[i % RAIL_COLORS.length]) as string;
      const icons = tile.icons ? `<div class="icons">${esc(tile.icons)}</div>` : `<div class="icons"></div>`;
      return `<div class="tile t-${color}">
      ${icons}
      <div><h3 class="sans">${esc(tile.title)}</h3>
      <p class="sans">${esc(tile.body)}</p></div>
    </div>`;
    })
    .join("\n    ");

  const stories = (content.stories ?? []).slice(0, 6);
  const storiesHtml = stories.length
    ? `<section class="stories">
${stories
  .map((s) => {
    const thumb = s.image
      ? (() => {
          const uri = imageOrNull(s.image, opts.baseDir, warnings, `story "${oneLine(s.headline, 30)}"`);
          return uri ? `\n    <div class="sart" style="background-image:url('${uri}')"></div>` : "";
        })()
      : "";
    const src = s.src ? `\n    <div class="src sans">${esc(s.src)}</div>` : "";
    return `  <article class="story">
    <div class="kicker sans">${esc(s.kicker)}</div>${thumb}
    <h4>${esc(s.headline)}</h4>
    <p>${esc(s.body)}</p>${src}
  </article>`;
  })
  .join("\n")}
</section>`
    : "";

  const outings = (content.outings ?? []).slice(0, 3);
  const showOutings = config.sections?.outings !== false && outings.length > 0;
  const outingsHtml = showOutings
    ? `<section class="band">
  <h2>🚌 Family Day Out — weather-gated picks</h2>
  <div class="outings">
${outings
  .map((o) => {
    const uri = imageOrNull(o.image, opts.baseDir, warnings, `outing "${oneLine(o.title, 30)}"`);
    const art = uri
      ? `<div class="art" style="background-image:url('${uri}')"></div>`
      : `<div class="art"></div>`;
    const fit = o.fit ? `\n        <span class="fit sans">${esc(o.fit)}</span>` : "";
    return `    <div class="outing">
      ${art}
      <div class="body">
        <div class="when sans">${esc(o.when)}</div>
        <h5>${esc(o.title)}</h5>
        <p>${esc(o.body)}</p>${fit}
      </div>
    </div>`;
  })
  .join("\n")}
  </div>
</section>`
    : "";

  const boxes: BoxContent[] = [];
  if (config.sections?.boxes !== false) {
    const runSheet = normalizeBoxItems(content.run_sheet);
    if (runSheet.length) boxes.push({ title: "Today's Run Sheet", items: runSheet });
    const horizon = normalizeBoxItems(content.horizon);
    if (horizon.length && config.sections?.horizon !== false) boxes.push({ title: "On The Horizon", items: horizon });
    if (content.word && config.sections?.word !== false) {
      boxes.push({
        title: "Word of the Day",
        items: [{ label: content.word.term, text: `— ${content.word.def}` }],
      });
    }
    for (const b of normalizeBoxes(content)) {
      if (boxes.length >= 6) break;
      boxes.push(b);
    }
  }
  const boxesHtml = boxes.length
    ? `<section class="strip" style="grid-template-columns:repeat(${Math.min(boxes.length, 3)},1fr)">
${boxes
  .map(
    (b) => `  <div class="box">
    <h6 class="sans">${esc(b.title)}</h6>
    <ul>
      ${b.items.map(itemHtml).join("\n      ")}
    </ul>
  </div>`,
  )
  .join("\n")}
</section>`
    : "";

  const doodles = (content.doodles ?? []).slice(0, 4);
  const doodleHtml =
    doodles.length && config.sections?.doodles !== false
      ? (() => {
          const figs = doodles
            .map((d) => {
              const uri = imageOrNull(d.image, opts.baseDir, warnings, "doodle");
              if (!uri) return "";
              const cap = esc(d.caption || "From the Art Desk");
              return `<figure><img src="${uri}" alt=""><figcaption>${cap}</figcaption></figure>`;
            })
            .filter(Boolean);
          return figs.length ? `\n<div class="doodles">\n  ${figs.join("\n  ")}\n</div>\n` : "";
        })()
      : "";

  // Together This Week + A Sentence For Today (Rob, 2026-12-23). Both are
  // optional and drop out entirely when empty — no stale template text.
  const together = (content.together ?? []).filter((t) => t && t.title && t.body).slice(0, 4);
  const togetherHtml =
    together.length && config.sections?.together !== false
      ? `<section class="together">
  <h2>Together This Week</h2>
  <p class="lede sans">Ideas, not appointments — pick one if the day allows.</p>
  <div class="ideas">
${together
  .map(
    (t) => `    <div class="idea">
      <div class="when sans">${esc(t.when || "This week")}</div>
      <h5>${esc(t.title)}</h5>
      <p>${esc(t.body)}</p>
      <span class="fit sans">${esc(t.fit || "Fits: all ages")}${t.where ? ` \u00b7 ${esc(t.where)}` : ""}</span>${t.src ? `
      <span class="src sans">${esc(t.src)}</span>` : ""}
    </div>`,
  )
  .join("\n")}
  </div>
</section>`
      : "";

  const priming = (content.priming ?? []).filter((t) => t && t.title && t.prepare).slice(0, 3);
  const primingHtml =
    priming.length && config.sections?.priming !== false
      ? `<section class="priming">
  <h2>Before You Go</h2>
  <p class="lede sans">What's coming today, and the one thing to have ready.</p>
  <div class="preps">
${priming
  .map(
    (t) => `    <div class="prep">
      <div class="w sans">${esc(t.when)}${t.proximity ? ` · ${esc(t.proximity)}` : ""}</div>
      <h5>${esc(t.title)}</h5>
      <p>${esc(t.prepare)}</p>${t.first_step ? `
      <div class="first"><b>First step</b>${esc(t.first_step)}</div>` : ""}
    </div>`,
  )
  .join("\n")}
  </div>
</section>`
      : "";

  const mindful = content.mindful && config.sections?.mindful !== false ? content.mindful : null;
  const mindfulHtml = mindful?.sentence
    ? `<section class="mindful">
  <div class="sentence">
    <div class="kicker sans">A sentence for today</div>
    <p class="line">${esc(mindful.sentence)}</p>
    <div class="by sans">${esc(mindful.source || "Emily")}</div>
  </div>
  <div class="pauses">
    <div class="pause"><span class="plabel sans">Time to exhale</span><span class="ptext">${esc(mindful.exhale || "One long breath out, longer than the breath in.")}</span></div>
    <div class="pause"><span class="plabel sans">Time to smile</span><span class="ptext">${esc(mindful.smile || "Find one good thing and say it out loud.")}</span></div>
  </div>
  <div class="encourage"><p>${esc(mindful.encouragement || "Good days are built out of ordinary ones.")}</p></div>
</section>`
    : "";

  const tagline = content.tagline ? `<div class="tagline sans">${esc(content.tagline)}</div>` : "";
  const signoff = esc(content.signoff ?? config.signoff ?? "…a brilliant day ahead.");
  const footer = esc(config.footer ?? "The Daily Paper · assembled by OpenClaw");
  const heroTag = esc(content.hero.tag || "Lead Story");
  const heroBadge = esc(content.hero.badge || "Hello");
  const heroImgHtml = heroSrc ? `<img src="${heroSrc}" alt="">` : `<div class="hero-fallback"></div>`;
  const wareas = weather
    ? `${esc(weather.desc ?? "")}${weather.wind ? ` · ${esc(weather.wind)}` : ""}<br>today ${esc(weather.todayLo ?? "?")} → ${esc(weather.todayHi ?? "?")}°C`
    : "weather not gathered";

  const css = `
  :root{
    --paper:#f7efe1; --ink:#231f1a; --ink-soft:#5c5348;
    --coral:#e8503a; --green:#2e9e5b; --purple:#8d6fd6; --gold:#e8a13c; --teal:#2e8b8b;
    --card-radius:18px;
  }
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{background:#efe6d6}
  body{
    width:${width}px;margin:0 auto;background:var(--paper);color:var(--ink);
    font-family:"DejaVu Serif",Georgia,"Times New Roman",serif;
    padding:34px 40px 26px;
    background-image:radial-gradient(rgba(120,90,50,.045) 1px,transparent 1px);
    background-size:5px 5px;
  }
  .sans{font-family:"DejaVu Sans",Helvetica,Arial,sans-serif}

  .masthead{text-align:center;border-bottom:4px double var(--ink);padding-bottom:14px;margin-bottom:20px;position:relative}
  .masthead h1{font-size:74px;letter-spacing:1px;font-weight:bold;line-height:1.05}
  .masthead .tagline{font-size:15px;letter-spacing:1.5px;text-transform:uppercase;color:var(--ink-soft);margin-top:6px}
  .masthead .rule-line{display:flex;justify-content:space-between;gap:18px;margin-top:8px;font-size:15px;color:var(--ink-soft);text-transform:uppercase;letter-spacing:2px}

  .grid{display:grid;grid-template-columns:1fr ${Math.round(width * 0.286)}px;gap:20px}
  .rail{display:flex;flex-direction:column;gap:18px}

  .hero{position:relative;border-radius:var(--card-radius);overflow:hidden;height:640px;box-shadow:0 3px 10px rgba(60,40,20,.18);background:linear-gradient(135deg,#e7d5b8,#c9d8d3)}
  .hero img{width:100%;height:100%;object-fit:cover;display:block}
  .hero-fallback{width:100%;height:100%;background:linear-gradient(135deg,#d9c4a3,#9fb7b0)}
  .hero .tag{position:absolute;top:20px;right:20px;background:#fff;padding:9px 20px;border-radius:999px;font-size:19px;font-weight:bold;box-shadow:0 2px 6px rgba(0,0,0,.2)}
  .hero .wx{position:absolute;left:24px;top:24px;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)}
  .hero .wx .city{font-size:30px;font-weight:bold}
  .hero .wx .temp{font-size:72px;font-weight:bold;line-height:.95}
  .hero .wx .meta{font-size:19px;line-height:1.35}
  .hero .bonjour{position:absolute;left:24px;bottom:22px;background:var(--coral);color:#fff;width:74px;height:74px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:bold;text-align:center;line-height:1.05;box-shadow:0 2px 6px rgba(0,0,0,.25)}
  .hero .lead{position:absolute;left:0;right:0;bottom:0;padding:22px 26px 20px;background:linear-gradient(transparent,rgba(20,12,6,.84) 38%);color:#fdf7ec}
  .hero .lead h2{font-size:33px;line-height:1.15;margin-bottom:7px}
  .hero .lead p{font-size:17.5px;line-height:1.4;max-width:860px}

  .tile{border-radius:var(--card-radius);padding:18px 20px;color:#fff;flex:1;display:flex;flex-direction:column;justify-content:space-between;min-height:140px;box-shadow:0 3px 10px rgba(60,40,20,.15)}
  .tile h3{font-size:22px;margin-top:8px}
  .tile .icons{font-size:32px;letter-spacing:6px;text-align:right;line-height:1;min-height:32px}
  .tile p{font-size:14.5px;line-height:1.35;opacity:.95;margin-top:4px}
  .t-coral{background:var(--coral)} .t-green{background:var(--green)}
  .t-purple{background:var(--purple)} .t-cream{background:#f3e3c3;color:var(--ink)}
  .t-gold{background:var(--gold)} .t-teal{background:var(--teal)}

  .stories{margin-top:22px;columns:3;column-gap:34px;column-rule:1px solid rgba(35,31,26,.25)}
  .story{break-inside:avoid;margin-bottom:22px}
  .story .kicker{font-size:12.5px;letter-spacing:2.5px;text-transform:uppercase;color:var(--coral);font-weight:bold;margin-bottom:4px}
  .story h4{font-size:20.5px;line-height:1.2;margin-bottom:5px}
  .story p{font-size:15px;line-height:1.45;color:#3a342c}
  .story .src{font-size:12px;color:var(--ink-soft);margin-top:5px;font-style:italic}

  .band{margin-top:8px;border-top:4px double var(--ink);padding-top:16px}
  .band>h2{font-size:30px;margin-bottom:12px}
  .outings{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
  .outing{background:#fff;border:1.5px solid rgba(35,31,26,.18);border-radius:var(--card-radius);overflow:hidden}
  .outing .art{height:110px;background-size:cover;background-position:center;background:linear-gradient(135deg,#d9c4a3,#9fb7b0)}
  .outing .body{padding:13px 16px 15px}
  .outing h5{font-size:18.5px;line-height:1.2;margin-bottom:5px}
  .outing .when{font-size:13px;font-weight:bold;color:var(--teal);letter-spacing:.5px;text-transform:uppercase;margin-bottom:5px}
  .outing p{font-size:14px;line-height:1.4;color:#3a342c}
  .outing .fit{display:inline-block;margin-top:8px;font-size:12px;background:var(--paper);border:1px solid rgba(35,31,26,.2);border-radius:999px;padding:3px 10px}

  .strip{margin-top:20px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;border-top:4px double var(--ink);padding-top:16px}
  .strip .box h6{font-size:13px;letter-spacing:2.5px;text-transform:uppercase;color:var(--purple);margin-bottom:6px}
  .strip .box ul{list-style:none;font-size:14.5px;line-height:1.55}
  .strip .box li b{font-weight:bold}
  .signoff{text-align:right;font-family:"DejaVu Serif",Georgia,serif;font-style:italic;font-size:22px;color:var(--ink-soft);margin-top:14px}
  .footer{margin-top:10px;text-align:center;font-size:12.5px;color:var(--ink-soft);letter-spacing:1.5px;text-transform:uppercase}

  .story .sart{height:110px;background-size:cover;background-position:center;border-radius:10px;margin:6px 0 9px;box-shadow:0 2px 6px rgba(60,40,20,.15)}
  .doodles{display:flex;gap:34px;justify-content:center;align-items:flex-end;margin:26px 10px 0}
  .doodles figure{margin:0;text-align:center}
  .doodles img{width:120px;height:120px;object-fit:contain;background:transparent}
  .doodles figcaption{font-size:11.5px;color:var(--ink-soft);margin-top:2px;font-style:italic}
  .doodles figure:nth-child(odd) img{transform:rotate(-1.6deg)}
  .doodles figure:nth-child(even) img{transform:rotate(1.4deg)}

  /* together this week (activity ideas) */
  .together{margin-top:20px;border-top:4px double var(--ink);padding-top:16px}
  .together>h2{font-size:30px;margin-bottom:2px}
  .together .lede{font-size:12.5px;color:var(--ink-soft);margin-bottom:12px;letter-spacing:.4px}
  .together .ideas{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
  .together .idea{background:#fff;border:1.5px solid rgba(35,31,26,.18);border-left:7px solid var(--green);border-radius:14px;padding:13px 16px 14px}
  .together .idea h5{font-size:18px;line-height:1.2;margin-bottom:4px}
  .together .idea .when{font-size:12.5px;font-weight:bold;color:var(--teal);letter-spacing:.5px;text-transform:uppercase;margin-bottom:5px}
  .together .idea p{font-size:14px;line-height:1.4;color:#3a342c}
  .together .idea .fit{display:inline-block;margin-top:8px;font-size:11.5px;background:var(--paper);border:1px solid rgba(35,31,26,.2);border-radius:999px;padding:3px 10px;color:var(--ink-soft)}
  .together .idea .src{display:block;margin-top:5px;font-size:10.5px;color:var(--ink-soft);font-style:italic}

  /* before you go (priming) */
  .priming{margin-top:20px;border-top:4px double var(--ink);padding-top:16px}
  .priming>h2{font-size:30px;margin-bottom:2px}
  .priming .lede{font-size:12.5px;color:var(--ink-soft);margin-bottom:12px;letter-spacing:.4px}
  .priming .preps{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
  .priming .prep{background:#fff;border:1.5px solid rgba(35,31,26,.18);border-top:6px solid var(--teal);border-radius:14px;padding:12px 15px 13px}
  .priming .prep .w{font-size:12.5px;font-weight:bold;color:var(--teal);letter-spacing:.6px;margin-bottom:3px}
  .priming .prep h5{font-size:16.5px;line-height:1.22;margin-bottom:6px}
  .priming .prep p{font-size:13.5px;line-height:1.4;color:#3a342c}
  .priming .prep .first{margin-top:8px;font-size:13px;line-height:1.35;background:var(--paper);border-left:4px solid var(--coral);border-radius:6px;padding:6px 9px}
  .priming .prep .first b{color:var(--coral);font-size:11px;letter-spacing:1.4px;text-transform:uppercase;display:block;margin-bottom:2px}

  /* a sentence for today */
  .mindful{margin-top:20px;display:grid;grid-template-columns:1.35fr 1fr .95fr;gap:18px;align-items:stretch}
  /* Warm cream card with a coloured spine, not a black block (Rob, 2026-12-23):
     a dark panel read as heavy and ominous on a page meant to encourage. */
  .mindful .sentence{background:#fffaf0;color:var(--ink);border:1.5px solid rgba(35,31,26,.18);border-left:9px solid var(--purple);border-radius:var(--card-radius);padding:20px 24px 18px;display:flex;flex-direction:column;justify-content:center;box-shadow:0 2px 8px rgba(60,40,20,.10)}
  .mindful .sentence .kicker{font-size:11.5px;letter-spacing:2.5px;text-transform:uppercase;color:var(--purple);font-weight:bold;margin-bottom:8px}
  .mindful .sentence .line{font-family:"DejaVu Serif",Georgia,serif;font-size:25px;line-height:1.26;font-style:italic;color:#2b2113}
  .mindful .sentence .by{font-size:12px;color:var(--ink-soft);margin-top:10px;letter-spacing:1.2px;text-transform:uppercase}
  .mindful .pauses{display:flex;flex-direction:column;gap:12px}
  .mindful .pause{flex:1;background:#fff;border:1.5px solid rgba(35,31,26,.18);border-radius:14px;padding:12px 15px;display:flex;flex-direction:column;justify-content:center}
  .mindful .pause .plabel{font-size:11.5px;letter-spacing:2px;text-transform:uppercase;font-weight:bold;color:var(--coral);margin-bottom:4px}
  .mindful .pause .ptext{font-size:14.5px;line-height:1.35;color:#3a342c}
  .mindful .encourage{background:var(--gold);border-radius:var(--card-radius);padding:18px 20px;display:flex;align-items:center}
  .mindful .encourage p{font-family:"DejaVu Serif",Georgia,serif;font-size:19px;line-height:1.3;font-style:italic;color:#2b2113}`;

  // Two-page press (Rob, 2026-12-23): the front page carries news, the back page
  // carries the practical furniture. config.render.pages = 2 turns it on.
  const twoPage = config.render?.pages === 2;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(config.title)} — ${esc(date)}</title>
<style>${css}
</style>
</head>
<body>

<header class="masthead">
  <h1>${esc(config.title)}</h1>
  ${tagline}
  <div class="rule-line sans">
    <span>${esc(formatLongDate(date))}</span>
    <span>${esc(config.edition || "Home Edition")}</span>
    <span>${esc(config.price || "Price: one cup of coffee")}</span>
  </div>
</header>

<div class="grid">
  <section class="hero">
    ${heroImgHtml}
    <div class="tag sans">${heroTag}</div>
    <div class="wx">
      <div class="city sans">${esc(city)}</div>
      <div class="temp">${temp}</div>
      <div class="meta sans">${metaLine}</div>
    </div>
    <div class="bonjour sans">${heroBadge}</div>
    <div class="lead">
      <h2>${esc(content.hero.headline)}</h2>
      <p>${esc(content.hero.body)}</p>
    </div>
  </section>

  <aside class="rail">
    ${railTiles}
  </aside>
</div>

${storiesHtml}
${outingsHtml}
${twoPage ? "<!-- PAGEBREAK -->" : ""}
${boxesHtml}
${primingHtml}
${togetherHtml}
${mindfulHtml}
${doodleHtml}
<div class="signoff">${signoff}</div>
<div class="footer sans">${footer}</div>

</body>
</html>
`;
  return { html, warnings };
}

export function findChromium(configChromiumPath?: string): string | null {
  const candidates: string[] = [];
  if (configChromiumPath) candidates.push(resolveFrom(process.cwd(), configChromiumPath));
  if (process.env.CHROMIUM_PATH) candidates.push(process.env.CHROMIUM_PATH);
  candidates.push(
    "/snap/bin/chromium",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  );
  const pathDirs = (process.env.PATH || "").split(path.delimiter);
  for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"]) {
    for (const dir of pathDirs) {
      if (dir) candidates.push(path.join(dir, name));
    }
  }
  for (const c of candidates) {
    if (c && exists(c)) {
      try {
        const st = fs.statSync(c);
        if (st.isFile()) return c;
      } catch {
        /* keep looking */
      }
    }
  }
  return null;
}

export interface PressResult {
  htmlPath: string;
  pngPath: string;
  /** Second sheet, when render.pages = 2. */
  page2Path?: string;
  /** Full-resolution PDF alongside the PNG (see makePdf). */
  pdfPath?: string;
  warnings: string[];
  trimmedTo?: number | null;
  chromium: string;
}

export async function renderEditionPng(
  html: string,
  htmlPath: string,
  pngPath: string,
  config: PaperConfig,
  opts: { keepHtml?: boolean } = {},
): Promise<PressResult> {
  ensureDir(path.dirname(htmlPath));
  ensureDir(path.dirname(pngPath));
  fs.writeFileSync(htmlPath, html, "utf8");
  const chromium = findChromium(config.render?.chromiumPath);
  if (!chromium) {
    throw new Error(
      "No Chromium/Chrome found. Set render.chromiumPath in paper.json or CHROMIUM_PATH. " +
        "macOS: /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    );
  }
  const width = config.render?.width ?? 1400;
  const height = config.render?.height ?? 5200;
  // Serve the self-contained HTML on loopback so Chromium (including snap-confined
  // builds) never needs filesystem access to the paper directory.
  const server = http.createServer((req, res) => {
    if (req.url === "/" || req.url?.startsWith("/edition")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(html);
    } else {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  // Snap-confined Chromium can only write inside the home directory, so screenshot
  // to a home cache path first and copy the result to the requested location.
  const scratchBase = exists(path.join(os.homedir(), "scratch")) ? path.join(os.homedir(), "scratch") : os.homedir();
  const shotTmp = path.join(scratchBase, `daily-paper-shot-${process.pid}-${Date.now()}.png`);
  ensureDir(path.dirname(shotTmp));
  let res: { code: number; stderr: string };
  try {
    res = await runCommand(
      chromium,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        `--window-size=${width},${height}`,
        `--screenshot=${shotTmp}`,
        `http://127.0.0.1:${port}/edition.html`,
      ],
      { timeoutMs: 90_000 },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (!exists(shotTmp) || fs.statSync(shotTmp).size < 20_000) {
    try {
      if (exists(shotTmp)) fs.unlinkSync(shotTmp);
    } catch {
      /* ignore */
    }
    throw new Error(`Chromium render failed (exit ${res.code}): ${res.stderr.slice(-400)}`);
  }
  fs.copyFileSync(shotTmp, pngPath);
  try {
    fs.unlinkSync(shotTmp);
  } catch {
    /* ignore */
  }
  let trimmedTo: number | null = null;
  if (config.render?.trim !== false) {
    trimmedTo = await trimCanvas(pngPath, width).catch(() => null);
  }
  // Two-page press: split the built HTML at the marker, then render EACH page as
  // its own sheet. Rendering the full document to page 1 and only splitting page 2
  // left page 1 carrying the whole paper (caught 2026-12-23).
  let page2Path: string | undefined;
  const marker = "<!-- PAGEBREAK -->";
  if (html.includes(marker)) {
    const docs = splitHtmlPages(html, marker);
    if (docs.length > 1) {
      // Page 1 alone replaces the full-document capture.
      const p1Html = buildPageDocument(docs[0], 1);
      await renderHtmlPage(p1Html, htmlPath, pngPath, width, config);
      const p2Html = buildPageDocument(docs[1], 2);
      const p2Path = pngPath.replace(/\.png$/i, "-p2.png");
      await renderHtmlPage(p2Html, htmlPath, p2Path, width, config);
      page2Path = p2Path;
    }
  }
  // A PNG attachment is down-scaled by most chat channels (OpenClaw caps outbound
  // images at 2048px on the long side), which makes body text unreadable on a
  // tall front page. A PDF sent as a document keeps full resolution (Rob,
  // 2026-12-23), so every edition also gets a PDF.
  let pdfPath: string | undefined;
  if (config.render?.pdf !== false) {
    const pages = page2Path ? [pngPath, page2Path] : [pngPath];
    pdfPath = await makePdf(pages, pngPath.replace(/\.png$/i, ".pdf")).catch(() => undefined);
  }
  if (opts.keepHtml === false) {
    try {
      fs.unlinkSync(htmlPath);
    } catch {
      /* non-fatal */
    }
  }
  return { htmlPath, pngPath, page2Path, pdfPath, warnings: [], trimmedTo, chromium };
}

/** Split a built edition at the PAGEBREAK marker into head + per-page bodies. */
export function splitHtmlPages(html: string, marker = "<!-- PAGEBREAK -->"): string[] {
  if (!html.includes(marker)) return [html];
  const headEnd = html.indexOf("</head>");
  const head = html.slice(0, headEnd + 7);
  const bodyOpen = html.indexOf("<body>", headEnd) + 6;
  const bodyClose = html.lastIndexOf("</body>");
  const prefix = html.slice(headEnd + 7, bodyOpen);
  const body = html.slice(bodyOpen, bodyClose);
  const tail = html.slice(bodyClose);
  return body.split(marker).map((chunk, i) => `${head}${prefix}${chunk}${tail}`);
}

/**
 * Add a page footer to an already-complete page document.
 *
 * splitHtmlPages returns one COMPLETE document per page (head + body + tail), so
 * this must not re-wrap. An earlier version prepended the head again, which
 * produced a document nested inside <body> and rendered page 2 as a blank sheet
 * (caught 2026-12-23).
 */
export function buildPageDocument(pageDoc: string, pageNo: number): string {
  const foot = `<div class="page-foot sans">page ${pageNo}</div>`;
  const bodyClose = pageDoc.lastIndexOf("</body>");
  return bodyClose >= 0 ? pageDoc.slice(0, bodyClose) + foot + pageDoc.slice(bodyClose) : pageDoc + foot;
}

/** Render one already-assembled page document to a PNG at pngPath. */
async function renderHtmlPage(
  pageHtml: string,
  htmlPath: string,
  pngPath: string,
  width: number,
  config: PaperConfig,
): Promise<void> {
  const tmpHtml = htmlPath.replace(/\.html$/i, `-${path.basename(pngPath, ".png")}.html`);
  ensureDir(path.dirname(tmpHtml));
  fs.writeFileSync(tmpHtml, pageHtml, "utf8");
  const chromium = findChromium(config.render?.chromiumPath);
  if (!chromium) throw new Error("No Chromium/Chrome found for the second page.");
  const server = http.createServer((req, res) => {
    if (req.url === "/" || req.url?.startsWith("/edition")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(pageHtml);
    } else {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const scratchBase = exists(path.join(os.homedir(), "scratch")) ? path.join(os.homedir(), "scratch") : os.homedir();
  const shotTmp = path.join(scratchBase, `daily-paper-p2-${process.pid}-${Date.now()}.png`);
  try {
    await runCommand(
      chromium,
      [
        "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage",
        "--hide-scrollbars", "--force-device-scale-factor=1",
        `--window-size=${width},5200`,
        `--screenshot=${shotTmp}`,
        `http://127.0.0.1:${port}/edition.html`,
      ],
      { timeoutMs: 90_000 },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (!exists(shotTmp) || fs.statSync(shotTmp).size < 20_000) {
    throw new Error("Second page render failed");
  }
  fs.copyFileSync(shotTmp, pngPath);
  try { fs.unlinkSync(shotTmp); } catch { /* ignore */ }
  if (config.render?.trim !== false) await trimCanvas(pngPath, width).catch(() => null);
}

const TRIM_SCRIPT = `
import sys
try:
    from PIL import Image
except Exception as e:
    print("NO_PIL")
    sys.exit(0)
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
w, h = im.size
px = im.load()
# The paper background is warm cream (~247,239,225). Find the last row that differs
# from the background somewhere in the central 90% of the width.
bg = px[w//2, h-1]
def row_has_content(y):
    step = max(1, w // 120)
    for x in range(int(w*0.03), int(w*0.97), step):
        r,g,b = px[x,y]
        if abs(r-bg[0]) + abs(g-bg[1]) + abs(b-bg[2]) > 18:
            return True
    return False
last = 0
for y in range(h-1, -1, -1):
    if row_has_content(y):
        last = y
        break
bottom = min(h, last + 34)
if bottom < h - 20:
    im.crop((0,0,w,bottom)).save(dst)
    print(bottom)
else:
    im.save(dst)
    print(h)
`;

async function trimCanvas(pngPath: string, _width: number): Promise<number | null> {
  const tmpOut = `${pngPath}.trim.png`;
  const helper = path.join(os.tmpdir(), `daily-paper-trim-${process.pid}.py`);
  fs.writeFileSync(helper, TRIM_SCRIPT, "utf8");
  try {
    const r = await runCommand("python3", [helper, pngPath, tmpOut], { timeoutMs: 30_000 });
    if (r.code === 0 && /^\d+/.test(r.stdout.trim()) && exists(tmpOut)) {
      const n = Number(r.stdout.trim().split(/\s+/)[0]);
      if (n > 0) {
        fs.renameSync(tmpOut, pngPath);
        return n;
      }
    }
    try {
      if (exists(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {
      /* ignore */
    }
    return null;
  } finally {
    try {
      fs.unlinkSync(helper);
    } catch {
      /* ignore */
    }
  }
}

export function defaultRenderDate(config: PaperConfig): string {
  return todayInTz(config.timezone);
}

const PDF_SCRIPT = `
import sys, io
try:
    from PIL import Image
except Exception:
    print("NO_PIL")
    sys.exit(0)
# usage: script.py <png> [<png> ...] <out.pdf> <page_width_in>
if len(sys.argv) < 3:
    print("usage: pdf <png...> <out.pdf> [page_width_in]")
    sys.exit(1)
out_pdf = sys.argv[-2]
page_w_in = float(sys.argv[-1])
srcs = sys.argv[1:-2]
pages = []
for sp in srcs:
    im = Image.open(sp).convert("RGB")
    w, h = im.size
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=88, subsampling=0, progressive=False, optimize=True)
    pages.append((w, h, buf.getvalue()))
pw = page_w_in * 72.0
objs = []
objs.append(b"")
objs.append(b"")
page_ids = []
for w, h, jpeg in pages:
    ph = pw * h / w
    content = ("q\\n%.2f 0 0 %.2f 0 0 cm\\n/Im0 Do\\nQ\\n" % (pw, ph)).encode()
    page_no = len(objs) + 1
    content_no = page_no + 1
    image_no = page_no + 2
    page_ids.append(page_no)
    objs.append(("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] "
                 "/Resources << /XObject << /Im0 %d 0 R >> >> /Contents %d 0 R >>"
                 % (pw, ph, image_no, content_no)).encode())
    objs.append(b"<< /Length " + str(len(content)).encode() + b" >>\\nstream\\n" + content + b"endstream")
    objs.append(("<< /Type /XObject /Subtype /Image /Width %d /Height %d "
                 "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>"
                 % (w, h, len(jpeg))).encode() + b"\\nstream\\n" + jpeg + b"\\nendstream")
kids = " ".join("%d 0 R" % i for i in page_ids)
objs[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
objs[1] = ("<< /Type /Pages /Kids [" + kids + "] /Count %d >>" % len(page_ids)).encode()
out = bytearray(b"%PDF-1.4\\n%\\xe2\\xe3\\xcf\\xd3\\n")
offsets = [0]
for i, body in enumerate(objs, start=1):
    offsets.append(len(out))
    out += ("%d 0 obj\\n" % i).encode() + body + b"\\nendobj\\n"
xref_at = len(out)
out += ("xref\\n0 %d\\n" % (len(objs) + 1)).encode()
out += b"0000000000 65535 f \\n"
for off in offsets[1:]:
    out += ("%010d 00000 n \\n" % off).encode()
out += ("trailer\\n<< /Size %d /Root 1 0 R >>\\nstartxref\\n%d\\n%%%%EOF\\n" % (len(objs) + 1, xref_at)).encode()
open(out_pdf, "wb").write(bytes(out))
print(out_pdf)
`;

/**
 * Write a full-resolution PDF beside the PNG. Text stays selectable-quality when
 * zoomed and the file is delivered as a document, so channels do not downscale it.
 * Non-fatal: a missing Pillow or any failure leaves the PNG delivery intact.
 */
export async function makePdf(pngPaths: string | string[], pdfPath: string, pageWidthIn = 11): Promise<string | undefined> {
  const list = Array.isArray(pngPaths) ? pngPaths : [pngPaths];
  if (!list.length || !list.every((p) => exists(p))) return undefined;
  const helper = path.join(os.tmpdir(), `daily-paper-pdf-${process.pid}-${Date.now()}.py`);
  fs.writeFileSync(helper, PDF_SCRIPT, "utf8");
  try {
    const r = await runCommand("python3", [helper, ...list, pdfPath, String(pageWidthIn)], { timeoutMs: 60_000 });
    if (r.code === 0 && exists(pdfPath) && fs.statSync(pdfPath).size > 20_000) return pdfPath;
    return undefined;
  } finally {
    try {
      fs.unlinkSync(helper);
    } catch {
      /* ignore */
    }
  }
}
