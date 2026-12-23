import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { editionPaths, type PaperConfig } from "./config.js";
import { saveEditionContent, ContentValidationError, loadEditionContent } from "./edition.js";
import { ensureDir, exists, readJson, writeJson } from "./util.js";

import { DOODLE_STYLE, HOUSE_STYLE, DEFAULT_ART_SIZES, type ArtConfig, type ArtSizes, type ArtKind } from "./style.js";

export { DOODLE_STYLE, HOUSE_STYLE, DEFAULT_ART_SIZES };
export type { ArtConfig, ArtSizes, ArtKind };

export function cleanPrompt(prompt: string, limit = 300): string {
  return String(prompt ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
}

export function styleFor(kind: ArtKind, config: PaperConfig): string {
  const art = config.art;
  return kind === "doodle" ? art?.doodleStyleSuffix || DOODLE_STYLE : art?.styleSuffix || HOUSE_STYLE;
}

export function buildImagePrompt(kind: ArtKind, prompt: string, config: PaperConfig): string {
  const base = cleanPrompt(prompt);
  if (!base) return "";
  return base + styleFor(kind, config);
}

export function sizeFor(kind: ArtKind, config: PaperConfig): [number, number] {
  const sizes = { ...DEFAULT_ART_SIZES, ...(config.art?.sizes ?? {}) };
  return sizes[kind];
}

// ---------------------------------------------------------------------------
// Workflow discovery
// ---------------------------------------------------------------------------

export function workflowCandidates(config: PaperConfig): string[] {
  const c: string[] = [];
  if (config.art?.workflowPath) c.push(config.art.workflowPath);
  if (process.env.KREA2_WORKFLOW) c.push(process.env.KREA2_WORKFLOW);
  c.push(path.join(os.homedir(), ".openclaw", "workspace", "comfyui", "api", "krea2_textfusion_realism_openwebui.json"));
  c.push(path.join(process.cwd(), "comfyui", "api", "krea2_textfusion_realism_openwebui.json"));
  return c.map((p) => (p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p));
}

export function resolveWorkflowPath(config: PaperConfig): string | null {
  for (const p of workflowCandidates(config)) {
    if (p && exists(p)) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// ComfyUI client (pure Node, no Python dependency)
// ---------------------------------------------------------------------------

interface WorkflowNodes {
  graph: Record<string, any>;
  promptNode: string;
  sizeNode: string;
  samplerNode: string;
  saveNode: string;
  negativeNode?: string;
}

export function inspectWorkflow(graph: Record<string, any>): WorkflowNodes {
  const entries = Object.entries(graph) as [string, any][];
  const sampler = entries.find(([, n]) => n?.class_type === "KSampler");
  if (!sampler) throw new Error("Workflow has no KSampler node");
  const [samplerNode, samplerDef] = sampler;
  const inputs = samplerDef.inputs ?? {};
  const positiveRef = Array.isArray(inputs.positive) ? String(inputs.positive[0]) : "";
  const negativeRef = Array.isArray(inputs.negative) ? String(inputs.negative[0]) : undefined;
  const latentRef = Array.isArray(inputs.latent_image) ? String(inputs.latent_image[0]) : "";
  const promptNode = positiveRef && graph[positiveRef]?.inputs && "text" in graph[positiveRef].inputs ? positiveRef : "";
  const sizeNode = latentRef && graph[latentRef]?.inputs && "width" in graph[latentRef].inputs ? latentRef : "";
  const save = entries.find(([, n]) => n?.class_type === "SaveImage");
  if (!promptNode) throw new Error("Workflow KSampler positive input is not a CLIPTextEncode node with a text field");
  if (!sizeNode) throw new Error("Workflow KSampler latent_image is not a node with width/height inputs");
  if (!save) throw new Error("Workflow has no SaveImage node");
  return {
    graph,
    promptNode,
    sizeNode,
    samplerNode,
    saveNode: save[0],
    negativeNode: negativeRef,
  };
}

export function loadWorkflow(workflowPath: string): Record<string, any> {
  const raw = readJson<any>(workflowPath, null);
  if (!raw) throw new Error(`Workflow not readable: ${workflowPath}`);
  const graph = raw.prompt && typeof raw.prompt === "object" ? raw.prompt : raw;
  return graph as Record<string, any>;
}

export interface ComfyImageOptions {
  prompt: string;
  width: number;
  height: number;
  outputPath: string;
  prefix: string;
  seed?: number;
  workflowPath: string;
  comfyUrl?: string;
  timeoutMs?: number;
  pollMs?: number;
}

export async function generateComfyImage(opts: ComfyImageOptions): Promise<{ path: string; seed: number; promptId: string }> {
  const comfy = (opts.comfyUrl || process.env.COMFY_URL || "http://127.0.0.1:8188").replace(/\/+$/, "");
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 32);
  const nodes = inspectWorkflow(loadWorkflow(opts.workflowPath));
  const g = nodes.graph;
  g[nodes.promptNode].inputs.text = opts.prompt;
  g[nodes.sizeNode].inputs.width = opts.width;
  g[nodes.sizeNode].inputs.height = opts.height;
  g[nodes.samplerNode].inputs.seed = seed;
  g[nodes.saveNode].inputs.filename_prefix = opts.prefix;
  if (nodes.negativeNode && g[nodes.negativeNode]?.inputs && "text" in g[nodes.negativeNode].inputs) {
    g[nodes.negativeNode].inputs.text = "text, letters, words, signage, shop sign, poster, newspaper, printed page, signature, watermark, logo, frame, border, blurry, deformed, extra limbs, ugly, family unfriendly";
  }

  const submit = await fetch(`${comfy}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: g }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!submit.ok) {
    const body = await submit.text().catch(() => "");
    throw new Error(`ComfyUI rejected the prompt (${submit.status}): ${body.slice(0, 300)}`);
  }
  const submitted = (await submit.json()) as { prompt_id?: string };
  if (!submitted.prompt_id) throw new Error("ComfyUI returned no prompt_id");
  const promptId = submitted.prompt_id;

  const timeoutMs = opts.timeoutMs ?? 240_000;
  const pollMs = opts.pollMs ?? 1500;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const histRes = await fetch(`${comfy}/history/${encodeURIComponent(promptId)}`, {
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(30_000, deadline - Date.now()))),
    }).catch(() => null);
    if (!histRes || !histRes.ok) continue;
    const hist = (await histRes.json()) as Record<string, any>;
    const entry = hist[promptId];
    if (!entry) continue;
    const msgs = JSON.stringify(entry.status?.messages ?? []);
    if (msgs.includes("execution_error")) throw new Error(`ComfyUI execution failed: ${msgs.slice(0, 500)}`);
    const done = Array.isArray(entry.status?.messages) && entry.status.messages.some((m: any) => Array.isArray(m) && m[0] === "execution_success");
    if (!done) continue;
    const images: any[] = [];
    for (const out of Object.values(entry.outputs ?? {}) as any[]) {
      for (const img of out?.images ?? []) images.push(img);
    }
    if (!images.length) throw new Error("ComfyUI finished but produced no images");
    const img = images[0];
    const url = `${comfy}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder ?? "")}&type=${encodeURIComponent(img.type ?? "output")}`;
    const remaining = Math.max(1_000, deadline - Date.now());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("ComfyUI image download timed out")), remaining);
    try {
      const fileRes = await fetch(url, { signal: controller.signal });
      if (!fileRes.ok) throw new Error(`Could not download ComfyUI image (${fileRes.status})`);
      const declared = Number(fileRes.headers.get("content-length") || 0);
      if (declared > MAX_IMAGE_BYTES) throw new Error(`ComfyUI image is larger than ${MAX_IMAGE_BYTES} bytes`);
      const reader = fileRes.body?.getReader();
      if (!reader) throw new Error("ComfyUI image response has no body");
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_IMAGE_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error(`ComfyUI image is larger than ${MAX_IMAGE_BYTES} bytes`);
        }
        chunks.push(value);
      }
      const buf = Buffer.concat(chunks);
      if (!sniffImageExt(buf)) throw new Error("ComfyUI response is not a supported image");
      ensureDir(path.dirname(opts.outputPath));
      writeFileSyncAtomic(opts.outputPath, buf);
      return { path: opts.outputPath, seed, promptId };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for ComfyUI prompt ${promptId}`);
}

function writeFileSyncAtomic(file: string, buf: Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

export async function comfyAvailable(config: PaperConfig): Promise<boolean> {
  const comfy = (config.art?.comfyUrl || process.env.COMFY_URL || "http://127.0.0.1:8188").replace(/\/+$/, "");
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`${comfy}/system_stats`, { signal: ctrl.signal });
    clearTimeout(t);
    return r.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Edition art
// ---------------------------------------------------------------------------

export interface ArtRunResult {
  ok: boolean;
  generated: string[];
  skipped: string[];
  failed: { slot: string; error: string }[];
  backend: string;
  notes: string[];
}

function relArt(editionDir: string, file: string): string {
  return path.relative(editionDir, file).split(path.sep).join("/");
}

function sniffImageExt(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 6 && (buf.subarray(0, 6).toString("ascii") === "GIF87a" || buf.subarray(0, 6).toString("ascii") === "GIF89a")) return "gif";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export async function generateArtForEdition(opts: {
  paperDir: string;
  date: string;
  config: PaperConfig;
  force?: boolean;
  timeoutMs?: number;
  pollMs?: number;
  only?: ArtKind;
  seed?: number;
}): Promise<ArtRunResult> {
  const { paperDir, date, config } = opts;
  const result: ArtRunResult = { ok: false, generated: [], skipped: [], failed: [], backend: config.art?.backend ?? "host", notes: [] };
  const backend = config.art?.backend ?? "host";
  if (backend === "none") {
    result.ok = true;
    result.notes.push("art backend is 'none'");
    return result;
  }
  if (backend === "host") {
    result.notes.push("art backend is 'host': using bundled stock fallback; set art.backend to 'comfy' for generated illustrations");
    return result;
  }
  const workflowPath = resolveWorkflowPath(config);
  if (!workflowPath) {
    result.notes.push("No Krea 2 workflow found; set art.workflowPath or KREA2_WORKFLOW");
    return result;
  }
  if (!(await comfyAvailable(config))) {
    result.notes.push(`ComfyUI not reachable at ${config.art?.comfyUrl || process.env.COMFY_URL || "http://127.0.0.1:8188"}`);
    return result;
  }

  const { content } = loadEditionContent(paperDir, date);
  if (!content) {
    result.notes.push(`No content-${date}.json — run the editorial wave first`);
    return result;
  }
  const paths = editionPaths(paperDir, date);
  const artDir = path.join(paths.dir, "art");
  ensureDir(artDir);
  const prompts = (content.art_prompts ?? {}) as {
    hero?: string;
    stories?: string[];
    outings?: string[];
    doodles?: (string | { prompt: string; caption?: string })[];
  };
  const want = (kind: ArtKind) => !opts.only || opts.only === kind;
  const run = async (kind: ArtKind, prompt: string | undefined, fileBase: string): Promise<string | null> => {
    if (!prompt || !prompt.trim()) return null;
    const file = path.join(artDir, `${fileBase}-${date}.png`);
    if (exists(file) && !opts.force) {
      result.skipped.push(relArt(paths.dir, file));
      return relArt(paths.dir, file);
    }
    const [width, height] = sizeFor(kind, config);
    try {
      await generateComfyImage({
        prompt: buildImagePrompt(kind, prompt, config),
        width,
        height,
        outputPath: file,
        prefix: fileBase,
        seed: opts.seed,
        workflowPath,
        comfyUrl: config.art?.comfyUrl,
        timeoutMs: opts.timeoutMs ?? config.art?.timeoutMs ?? 240_000,
        pollMs: opts.pollMs,
      });
      result.generated.push(relArt(paths.dir, file));
      return relArt(paths.dir, file);
    } catch (e) {
      result.failed.push({ slot: fileBase, error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  };

  const c = content as any;
  if (want("hero") && prompts.hero) {
    const keep = c.hero_image && exists(path.resolve(paths.dir, c.hero_image));
    if (keep && !opts.force) result.skipped.push(c.hero_image);
    else {
      const rel = await run("hero", prompts.hero, "hero");
      if (rel) c.hero_image = rel;
    }
  }
  const stories: any[] = Array.isArray(c.stories) ? c.stories : [];
  for (let i = 0; i < Math.min((prompts.stories ?? []).length, stories.length, 6); i++) {
    if (!want("story")) break;
    const keep = stories[i]?.image && exists(path.resolve(paths.dir, stories[i].image));
    if (keep && !opts.force) {
      result.skipped.push(stories[i].image);
      continue;
    }
    const rel = await run("story", prompts.stories?.[i], `story${i + 1}`);
    if (rel) stories[i].image = rel;
  }
  const outings: any[] = Array.isArray(c.outings) ? c.outings : [];
  for (let i = 0; i < Math.min((prompts.outings ?? []).length, outings.length, 3); i++) {
    if (!want("outing")) break;
    const keep = outings[i]?.image && exists(path.resolve(paths.dir, outings[i].image));
    if (keep && !opts.force) {
      result.skipped.push(outings[i].image);
      continue;
    }
    const rel = await run("outing", prompts.outings?.[i], `outing${i + 1}`);
    if (rel) outings[i].image = rel;
  }
  if (want("doodle")) {
    const doodlePrompts = (prompts.doodles ?? []).slice(0, 4);
    const made: { image: string; caption: string }[] = [];
    for (let i = 0; i < doodlePrompts.length; i++) {
      const existing = (c.doodles ?? [])[i];
      if (existing?.image && exists(path.resolve(paths.dir, existing.image)) && !opts.force) {
        result.skipped.push(existing.image);
        made.push(existing);
        continue;
      }
      // A doodle may be a bare prompt or {prompt, caption}. The caption is what
      // connects the sketch to a story on the page; an uncaptioned doodle reads
      // as a random drawing, so the empty placeholder is the last resort only.
      const entry = doodlePrompts[i];
      const prompt = typeof entry === "string" ? entry : entry?.prompt ?? "";
      const caption = typeof entry === "string" ? "" : (entry?.caption ?? "").trim();
      if (!prompt) continue;
      const rel = await run("doodle", prompt, `doodle${i + 1}`);
      if (rel) made.push({ image: rel, caption: caption || "From the Art Desk" });
    }
    if (made.length) c.doodles = made;
  }

  if (result.generated.length) {
    try {
      saveEditionContent(paperDir, date, c);
    } catch (e) {
      const msg = e instanceof ContentValidationError ? e.errors.join("; ") : e instanceof Error ? e.message : String(e);
      result.notes.push(`Art generated but content update failed validation: ${msg}`);
      return result;
    }
  }
  result.ok = result.failed.length === 0;
  return result;
}
