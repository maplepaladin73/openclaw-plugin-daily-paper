import path from "node:path";
import { editionPaths, loadConfig, type PaperConfig } from "./config.js";
import { saveEditionContent, loadEditionContent } from "./edition.js";
import { exists, fetchJson, packageAsset, readJson, todayInTz, writeJson } from "./util.js";
import type { DiscoveryResult } from "./discover.js";
import type { LocalData } from "./gather.js";
import type { EditionContent, ValidationResult } from "./content.js";
import type { WireData } from "./render.js";
import fs from "node:fs";

export function buildEditorialPrompt(opts: {
  config: PaperConfig;
  paperDir: string;
  date: string;
  sources?: DiscoveryResult | null;
  wire?: WireData | null;
  local?: LocalData | null;
}): string {
  const { config, paperDir, date } = opts;
  const paths = editionPaths(paperDir, date);
  const lines: string[] = [];
  lines.push(`# Editorial wave — ${config.title}`);
  lines.push("");
  lines.push(`Today (${config.timezone}): ${date}`);
  lines.push(`Paper directory: ${paperDir}`);
  lines.push("");
  lines.push("You are the editor of a one-page family newspaper. Your job is to turn the gathered material into one coherent, honest, useful front page.");
  lines.push("");
  lines.push("## Inputs (read these first)");
  lines.push(`- Environment, profile, integration map: ${path.join(paperDir, config.sources ?? "sources.json")}`);
  lines.push(`- Weather and wire notes: ${paths.wire}`);
  lines.push(`- Calendar, routines, to-dos, holiday planner: ${paths.local}`);
  lines.push(`- Existing edition content (only to avoid repeating today): ${paths.content}`);
  lines.push("");
  lines.push("## Optional research");
  lines.push("- Use the web_search / web_fetch tools (or your host's search) for up to 3 current, consequential stories that matter to the household described in sources.json. Prefer primary/official sources. Link or name the source in each story's `src` field. Never invent a URL or a fact.");
  lines.push("- If search is unavailable, write fewer stories rather than filler.");
  lines.push("");
  lines.push("## Output");
  lines.push(`Write the day's content JSON for ${date} using the daily_paper_save_content tool (or the CLI: openclaw daily-paper content --date ${date} --file <json> --dir ${paperDir}).`);
  lines.push("Schema:");
  lines.push(`- "hero": {"headline": string, "body": string, "tag"?: string, "badge"?: string} — the lead: the single most useful/important thing today. Max 160/900 chars.`);
  lines.push("");
  lines.push("### What the front page is for (read twice)");
  lines.push("This is a family newspaper, not a chore list and not a weather advisory. The hero is the one thing a tired parent should read first and feel oriented or cheered by. Chores, errands, gutter-clearing, ice-scraping and \"do X before dark\" instructions belong in the run sheet or a rail tile — NEVER in the hero.");
  lines.push("- Lead in this order: (1) a child's event, appointment, or milestone that is actually today; (2) a holiday or Shabbat that changes the day; (3) a researched story that genuinely matters to this household; (4) a real piece of good news. Weather and chores rank BELOW all of these and belong in a rail tile or the run sheet.");
  lines.push("- If the day's biggest fact really is the weather, write the headline about the day itself (\"A wet Christmas Eve, then the freeze\") and keep the body about what the day will be like — no imperative to-do list.");
  lines.push("- No instruction verbs in the headline (do, get, finish, clear, fix, check, remember, clean, shovel, repair). A headline reports; it does not assign work.");
  lines.push("- Warm, concrete, human. Never scolding, never a warning label.");
  lines.push("- One rail tile may carry the practical weather/logistics note; the other tiles should be things worth knowing.");
  lines.push(`- "rail": 0-4 tiles {"title","body","icons"?, "color"?}. colors: coral, green, purple, gold, cream, teal. Never pad: fewer real tiles beat filler. Never restate a back-page box, the weather panel, or the run sheet as a tile.`);
  lines.push(`- "stories": 0-6 {"kicker","headline","body","src"?}. Sections are honest-size; drop what there is not enough real news for.`);
  lines.push(`- "outings": 0-3 {"when","title","body","fit"?} — real, weather-compatible outings from three legitimate sources: (a) a calendar item in local.json; (b) a searched local event, named in the body; (c) a profile-grounded suggestion (free museum evening, library storytime, a known trail). Respect Shabbat/holidays if the profile says so. Apply a REAL weather gate: rain/snow/extreme cold means indoor or dry-window picks only. Empty means the section disappears.`);
  lines.push(`- "run_sheet": string[] — today's actual schedule from local.json (routines + today's events). Use labels like "8:10" when a time exists.`);
  lines.push(`- "horizon": [{"label","text"}] 0-5 — real upcoming calendar items from local.json.`);
  lines.push(`- "word": {"term","def"} | null — an optional word of the day.`);
  lines.push(`- "boxes": [{"title","items":[{"label"?,"text"}]}] 0-4 — extra back-page boxes. Include: "To-Do" (from local.todos, omit if empty), "Holiday Planner" (from local.holidayPlanner, omit if empty), "Shopping" (from local.shopping or holiday shopping lists, omit if empty). Skip empty boxes entirely.`);
  lines.push(`- "mindful"?: {"sentence","source"?,"exhale"?,"smile"?,"encouragement"?} — an optional daily grounding line plus pause points. Omit if you have nothing honest; never invent a therapist's words or attribute a line to a real person unless the source says so.`);
  lines.push(`- "together"?: 0-4 {"title","body","when"?,"fit"?,"cost"?} — SUGGESTED family activities, clearly ideas and never presented as calendar events. Favour low-effort, low-cost, at-home or nearby things that suit this household's ages and the real weather/season. Do not put real appointments here.`);
  lines.push(`- "doodles": 0-4 — leave empty now; the Art wave fills images.`);
  lines.push(`- "art_prompts.doodles": exactly 2 objects {"prompt","caption"}. The caption is REQUIRED: 3-5 words naming what the sketch refers to, tied to something actually on this page (a story, an outing, the weather). Never "From the Art Desk" — an uncaptioned doodle reads as a random drawing.`);
  lines.push(`- "art_prompts": {"hero": string, "stories": string[], "outings": string[], "doodles": string[]} — short visual descriptions for the Art wave. Never include text/lettering instructions.`);
  lines.push(`- "signoff"?, "tagline"? — optional colophon text.`);
  lines.push("");
  lines.push("## Rules");
  lines.push("- Plain text only in content fields (no Markdown, no HTML).");
  lines.push("- No placeholder text (TODO, TBD, Lorem ipsum, template braces).");
  lines.push("- Calendar entries are authoritative. Never invent birthdays, camps, appointments, transport, or Shabbat/holiday times. If it is not in local.json or the profile, omit it.");
  lines.push("- Every story that names a specific source must include that `src`; prefer 'Family calendar' for calendar items.");
  lines.push("- Keep it useful, warm, and short. This is a newspaper, not a report.");
  lines.push("");
  lines.push("After saving, reply with one line: the hero headline and the number of stories/boxes. The Press wave will deliver the paper.");
  return lines.join("\n");
}

function extractJson(text: string): unknown | null {
  const trimmed = text.trim();
  const candidates: string[] = [];
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence) candidates.push(fence[1].trim());
  candidates.push(trimmed);
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function runEditorialWithLlm(opts: {
  paperDir: string;
  config: PaperConfig;
  date: string;
}): Promise<{ contentPath: string; validation: ValidationResult; model: string }> {
  const { paperDir, config, date } = opts;
  const { baseUrl, model, apiKeyEnv } = config.llm ?? { baseUrl: "", model: "", apiKeyEnv: "" };
  if (!baseUrl || !model) {
    throw new Error(
      "Editorial wave has no LLM configured. Either run the editorial wave as an OpenClaw agent turn (prompts/editorial.md) or set llm.baseUrl/model/apiKeyEnv in paper.json.",
    );
  }
  const sources = readJson<DiscoveryResult>(path.join(paperDir, config.sources ?? "sources.json"), null);
  const paths = editionPaths(paperDir, date);
  const wire = readJson<WireData>(paths.wire, null);
  const local = readJson<LocalData>(paths.local, null);
  const prompt = buildEditorialPrompt({ config, paperDir, date, sources, wire, local });
  const key = apiKeyEnv ? process.env[apiKeyEnv] ?? "" : "";
  const url = `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);
  let data: any = null;
  let err = "";
  try {
    const r = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [
          { role: "system", content: "You write a family newspaper edition as strict JSON. Reply with the JSON object only." },
          { role: "user", content: prompt },
        ],
      }),
    });
    const text = await r.text();
    try {
      data = JSON.parse(text);
    } catch {
      err = `non-JSON response (${r.status}): ${text.slice(0, 300)}`;
    }
    if (!r.ok && !err) err = `gateway ${r.status}: ${text.slice(0, 300)}`;
  } catch (e) {
    err = `request failed: ${String(e)}`;
  } finally {
    clearTimeout(timer);
  }
  if (err || !data) throw new Error(`Editorial LLM call failed: ${err || "empty response"}`);
  const text = String(data?.choices?.[0]?.message?.content ?? "");
  const parsed = extractJson(text);
  if (!parsed) {
    writeJson(path.join(paths.dir, "editorial-raw.json"), { model, text, at: new Date().toISOString() });
    throw new Error("Editorial LLM did not return parseable JSON (raw saved to editorial-raw.json)");
  }
  const saved = saveEditionContent(paperDir, date, parsed);
  writeJson(path.join(paths.dir, "editorial-meta.json"), { model, finishedAt: new Date().toISOString() });
  return { contentPath: saved.contentPath, validation: saved.validation, model };
}

export function editorialInputFiles(paperDir: string, config: PaperConfig, date: string): string[] {
  const paths = editionPaths(paperDir, date);
  return [path.join(paperDir, config.sources ?? "sources.json"), paths.wire, paths.local].filter((f) => exists(f));
}

export function promptFilePath(name: "editorial" | "press"): string {
  return packageAsset("prompts", `${name}.md`);
}

export function readPromptTemplate(name: "editorial" | "press"): string {
  return fs.readFileSync(promptFilePath(name), "utf8");
}

export function defaultDateFor(config: PaperConfig): string {
  return todayInTz(config.timezone);
}
