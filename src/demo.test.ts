import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findChromium } from "./render.js";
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
  }, 120_000);
});
