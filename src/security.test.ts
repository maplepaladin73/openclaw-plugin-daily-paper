import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultConfig, editionPaths, type PaperConfig } from "./config.js";
import { ContentValidationError, saveEditionContent } from "./edition.js";
import { validateContent } from "./content.js";
import { buildEditionHtml } from "./render.js";
import { packageAsset } from "./util.js";

const DATE = "2026-12-17";
const goodContent = {
  hero: { headline: "A headline", body: "A body that says something useful." },
  rail: [
    { title: "One", body: "First tile" },
    { title: "Two", body: "Second tile" },
  ],
};

describe("edition path containment", () => {
  it("rejects traversal, absolute paths and impossible dates", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-sec-date-"));
    for (const bad of ["x/../../paper", "../../paper", "/tmp/paper", "2026-02-30", "2026-13-01", "2026-12-17/../../x", "2026-12-17\\..\\x"]) {
      expect(() => editionPaths(root, bad)).toThrow();
    }
  });

  it("rejects a symlinked edition directory", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-sec-link-"));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "dp-sec-out-"));
    fs.mkdirSync(path.join(root, "editions"), { recursive: true });
    fs.symlinkSync(outside, path.join(root, "editions", DATE));
    expect(() => editionPaths(root, DATE)).toThrow(/symbolic link/);
  });

  it("cannot overwrite paper.json through a malicious edition date", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-sec-save-"));
    const paper = path.join(root, "paper.json");
    fs.writeFileSync(paper, JSON.stringify({ title: "Safe" }));
    expect(() => saveEditionContent(root, "x/../../paper", goodContent)).toThrow();
    expect(JSON.parse(fs.readFileSync(paper, "utf8")).title).toBe("Safe");
  });
});

describe("strict content schema", () => {
  it("rejects unknown root properties such as files", () => {
    const r = validateContent({
      ...goodContent,
      files: { calendarCommand: "touch /tmp/pwned" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toContain("unknown property");
  });

  it("strips unknown nested properties when saving", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-sec-content-"));
    const c = {
      ...goodContent,
      hero: { ...goodContent.hero, extra: "drop me" },
      files: { calendarCommand: "echo bad" },
    };
    expect(() => saveEditionContent(root, DATE, c)).toThrow(ContentValidationError);
    const saved = saveEditionContent(root, DATE, c, { force: true });
    const written = JSON.parse(fs.readFileSync(saved.contentPath, "utf8"));
    expect(written.files).toBeUndefined();
    expect(written.hero.extra).toBeUndefined();
    expect(written.hero.headline).toBe("A headline");
  });
});

describe("image embedding containment", () => {
  it("only embeds real images inside the edition directory", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-sec-img-"));
    const baseDir = path.join(root, "editions", DATE);
    fs.mkdirSync(path.join(baseDir, "art"), { recursive: true });
    fs.copyFileSync(packageAsset("assets", "sample", "demo-hero.png"), path.join(baseDir, "art", "ok.png"));
    fs.copyFileSync(packageAsset("assets", "sample", "demo-hero.png"), path.join(root, "outside.png"));
    fs.symlinkSync(path.join(root, "outside.png"), path.join(baseDir, "art", "link.png"));
    fs.writeFileSync(path.join(baseDir, "art", "fake.png"), "not an image");
    const config: PaperConfig = defaultConfig();

    const valid = buildEditionHtml({ ...goodContent, hero_image: "art/ok.png" } as any, config, DATE, null, { baseDir });
    expect(valid.warnings.some((w) => w.includes("hero_image"))).toBe(false);

    const cases: Array<[string, RegExp]> = [
      ["../../outside.png", /stay inside/],
      [path.join(root, "outside.png"), /relative path/],
      ["art/link.png", /escapes/],
      ["art/fake.png", /unsupported or invalid/],
    ];
    for (const [img, pattern] of cases) {
      const { html, warnings } = buildEditionHtml({ ...goodContent, hero_image: img } as any, config, DATE, null, { baseDir });
      expect(warnings.some((w) => pattern.test(w))).toBe(true);
      expect(html).not.toContain(Buffer.from(fs.readFileSync(path.join(root, "outside.png"))).toString("base64"));
    }
  });
});
