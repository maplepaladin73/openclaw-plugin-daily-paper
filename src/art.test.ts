import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildImagePrompt, generateArtForEdition, generateComfyImage, inspectWorkflow, saveHostImage, HOUSE_STYLE, DOODLE_STYLE } from "./art.js";
import { defaultConfig } from "./config.js";
import { buildCronSpecs } from "./cron.js";

const WORKFLOW = {
  prompt: {
    "3": {
      class_type: "KSampler",
      inputs: { seed: 1, positive: ["6", 0], negative: ["13", 0], latent_image: ["5", 0] },
    },
    "5": { class_type: "EmptyLatentImage", inputs: { width: 512, height: 512 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: "" } },
    "13": { class_type: "CLIPTextEncode", inputs: { text: "" } },
    "29": { class_type: "SaveImage", inputs: { filename_prefix: "" } },
  },
};

const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
});

async function startFakeComfy() {
  const posted: any[] = [];
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/prompt") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        posted.push(JSON.parse(body));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ prompt_id: "p1" }));
      });
      return;
    }
    if (url.pathname === "/history/p1") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          p1: {
            status: { messages: [["execution_success", {}]] },
            outputs: { "29": { images: [{ filename: "out.png", subfolder: "", type: "output" }] } },
          },
        }),
      );
      return;
    }
    if (url.pathname === "/view") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(png);
      return;
    }
    if (url.pathname === "/system_stats") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  servers.push(server);
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return { url: `http://127.0.0.1:${port}`, posted, png };
}

describe("art style and workflow", () => {
  it("uses the house style and the separate doodle style", () => {
    const config = defaultConfig();
    const hero = buildImagePrompt("hero", "Snow on a cedar hedge at dawn", config);
    expect(hero).toContain("vintage newspaper illustration");
    expect(hero).toContain("warm muted palette");
    expect(hero).toContain("no text");
    expect(hero).not.toContain("Marguerite");
    expect(buildImagePrompt("doodle", "A mitten", config)).toContain("monochrome ink doodle");
    expect(buildImagePrompt("hero", "   ", config)).toBe("");
    expect(HOUSE_STYLE).toContain("richly detailed scene");
    expect(DOODLE_STYLE).toContain("#f7efe1");
  });

  it("finds nodes by class type rather than hardcoded ids", () => {
    const n = inspectWorkflow(JSON.parse(JSON.stringify(WORKFLOW)).prompt);
    expect(n.promptNode).toBe("6");
    expect(n.sizeNode).toBe("5");
    expect(n.samplerNode).toBe("3");
    expect(n.saveNode).toBe("29");
    expect(n.negativeNode).toBe("13");
  });

  it("patches prompt, size, seed and prefix and downloads the image", async () => {
    const comfy = await startFakeComfy();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dp-comfy-"));
    const workflowPath = path.join(dir, "workflow.json");
    fs.writeFileSync(workflowPath, JSON.stringify(WORKFLOW));
    const out = path.join(dir, "hero.png");
    const r = await generateComfyImage({
      prompt: "test prompt" + HOUSE_STYLE,
      width: 1216,
      height: 640,
      outputPath: out,
      prefix: "hero",
      seed: 42,
      workflowPath,
      comfyUrl: comfy.url,
      timeoutMs: 5000,
      pollMs: 5,
    });
    expect(r.seed).toBe(42);
    expect(fs.readFileSync(out)).toEqual(comfy.png);
    expect(comfy.posted).toHaveLength(1);
    const graph = comfy.posted[0].prompt;
    expect(graph["6"].inputs.text).toContain("vintage newspaper illustration");
    expect(graph["5"].inputs).toMatchObject({ width: 1216, height: 640 });
    expect(graph["3"].inputs.seed).toBe(42);
    expect(graph["29"].inputs.filename_prefix).toBe("hero");
    expect(graph["13"].inputs.text).toContain("watermark");
  });

  it("generates all slots for an edition and writes relative paths", async () => {
    const comfy = await startFakeComfy();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-art-edition-"));
    const workflowPath = path.join(root, "workflow.json");
    fs.writeFileSync(workflowPath, JSON.stringify(WORKFLOW));
    const paperDir = path.join(root, "paper");
    const date = "2026-12-17";
    const editionDir = path.join(paperDir, "editions", date);
    fs.mkdirSync(editionDir, { recursive: true });
    fs.writeFileSync(
      path.join(editionDir, `content-${date}.json`),
      JSON.stringify({
        hero: { headline: "Library reopens", body: "A real body about the library reopening." },
        rail: [
          { title: "One", body: "Tile one" },
          { title: "Two", body: "Tile two" },
        ],
        stories: [{ kicker: "Civic", headline: "Story", body: "Body" }],
        outings: [{ when: "Saturday", title: "Market", body: "Body" }],
        art_prompts: {
          hero: "A snowy small-town library at dawn",
          stories: ["A work truck salting a road"],
          outings: ["A winter market with string lights"],
          doodles: ["A library card in snow"],
        },
      }),
    );
    const config = defaultConfig({
      art: { backend: "comfy", comfyUrl: comfy.url, workflowPath, timeoutMs: 5000, styleSuffix: HOUSE_STYLE, doodleStyleSuffix: DOODLE_STYLE, sizes: { hero: [1216, 640], story: [512, 320], outing: [512, 384], doodle: [384, 384] } },
    });
    const r = await generateArtForEdition({ paperDir, date, config, pollMs: 5, seed: 7 });
    expect(r.ok).toBe(true);
    expect(r.generated).toHaveLength(4);
    const saved = JSON.parse(fs.readFileSync(path.join(editionDir, `content-${date}.json`), "utf8"));
    expect(saved.hero_image).toBe("art/hero-2026-12-17.png");
    expect(saved.stories[0].image).toBe("art/story1-2026-12-17.png");
    expect(saved.outings[0].image).toBe("art/outing1-2026-12-17.png");
    expect(saved.doodles[0]).toMatchObject({ image: "art/doodle1-2026-12-17.png", caption: "From the Art Desk" });
    for (const rel of [saved.hero_image, saved.stories[0].image, saved.outings[0].image, saved.doodles[0].image]) {
      expect(fs.existsSync(path.join(editionDir, rel))).toBe(true);
    }
    const promptTexts = comfy.posted.map((p) => p.prompt["6"].inputs.text);
    expect(promptTexts.some((t) => t.includes("monochrome ink doodle"))).toBe(true);
    expect(promptTexts.some((t) => t.includes("A snowy small-town library at dawn, vintage newspaper illustration"))).toBe(true);

    // second run keeps existing images instead of regenerating
    const again = await generateArtForEdition({ paperDir, date, config, pollMs: 5 });
    expect(again.generated).toHaveLength(0);
    expect(again.skipped.length).toBeGreaterThanOrEqual(4);
    expect(comfy.posted).toHaveLength(4);
  });
});

describe("cron art wave backend", () => {
  it("uses a command wave when comfy is configured", () => {
    const config = defaultConfig({ art: { ...defaultConfig().art, backend: "comfy" } });
    const specs = buildCronSpecs(config, "/tmp/paper", "openclaw");
    const art = specs.find((s) => s.wave === "art")!;
    expect(art.kind).toBe("command");
    expect(art.args.join(" ")).toContain("wave art");
  });

  it("keeps the agent wave for the host image tool", () => {
    const specs = buildCronSpecs(defaultConfig(), "/tmp/paper", "openclaw");
    expect(specs.find((s) => s.wave === "art")!.kind).toBe("agent");
  });
});

describe("host image import", () => {
  it("copies a real image into the edition and rejects non-images", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-host-art-"));
    const source = path.join(root, "generated.png");
    fs.copyFileSync(path.join(process.cwd(), "assets", "sample", "demo-hero.png"), source);
    const saved = saveHostImage({ paperDir: path.join(root, "paper"), date: "2026-12-17", slot: "story", index: 1, sourcePath: source });
    expect(saved.image).toBe("art/story2-2026-12-17.png");
    expect(fs.existsSync(saved.file)).toBe(true);
    const fake = path.join(root, "fake.png");
    fs.writeFileSync(fake, "not an image");
    expect(() => saveHostImage({ paperDir: path.join(root, "paper"), date: "2026-12-17", slot: "hero", sourcePath: fake })).toThrow(/not a supported/);
  });
});
