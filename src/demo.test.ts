import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findChromium } from "./render.js";
import { validateContent } from "./content.js";
import { demoEdition } from "./waves.js";

const hasChromium = Boolean(findChromium());

describe.skipIf(!hasChromium)("demo edition (end-to-end render)", () => {
  it("renders the mock family edition without network or model", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dp-demo-test-"));
    const r = await demoEdition({ dir, date: "2026-12-17" });
    expect(fs.existsSync(r.pngPath)).toBe(true);
    expect(fs.statSync(r.pngPath).size).toBeGreaterThan(100_000);
    expect(r.warnings).toEqual([]);
    expect(fs.existsSync(path.join(dir, "editions", "2026-12-17", "daily-paper-2026-12-17.html"))).toBe(true);
    const html = fs.readFileSync(path.join(dir, "editions", "2026-12-17", "daily-paper-2026-12-17.html"), "utf8");
    expect(html).toContain("The Daily Paper");
    expect(html).toContain("Library reading room reopens Saturday");
    expect(html).toContain("To-Do");
    expect(html).toContain("Holiday Planner");
    expect(html).toContain("Shopping");
    // The demo edition also produces the full-resolution PDF that the press
    // wave delivers (Rob, 2026-12-23).
    const pdf = r.pdfPath ?? path.join(dir, "editions", "2026-12-17", "daily-paper-2026-12-17.pdf");
    expect(fs.existsSync(pdf)).toBe(true);
    expect(fs.readFileSync(pdf).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(fs.statSync(pdf).size).toBeGreaterThan(200_000);
  }, 120_000);

  it("ships mock content that passes the same validation the editorial wave must pass", () => {
    const mock = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "mock", "content.json"), "utf8"));
    const r = validateContent(mock);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    // Every story names its source — the README makes that promise.
    for (const story of mock.stories ?? []) {
      expect(typeof story.src).toBe("string");
      expect(story.src.length).toBeGreaterThan(0);
    }
  });
});
