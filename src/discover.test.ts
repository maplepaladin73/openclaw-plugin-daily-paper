import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultConfig } from "./config.js";
import { discoverResources } from "./discover.js";

const originalEnv = { ...process.env };
afterEach(() => {
  process.env = { ...originalEnv };
});

describe("discoverResources", () => {
  it("maps workspace, memory, profile and integrations without touching the network", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-discover-"));
    const ws = path.join(root, "workspace");
    fs.mkdirSync(path.join(ws, "memory"), { recursive: true });
    fs.writeFileSync(path.join(ws, "USER.md"), "# USER.md - Sam\n- Sam (Sample)\n- Partner: Jordan\n- Children: Bram, Lucy\n");
    fs.writeFileSync(path.join(ws, "memory", "2026-12-16.md"), "- Fixed the porch light\n- Read about the library repair\n");
    fs.writeFileSync(path.join(ws, "memory", "2026-12-17.md"), "- Planned the Winter Fair list\n");
    const calendar = path.join(root, "calendar.json");
    fs.writeFileSync(calendar, JSON.stringify([{ date: "2026-12-17", title: "Parent council call" }]));

    process.env.OPENCLAW_WORKSPACE = ws;
    process.env.OPENCLAW_CONFIG_PATH = path.join(root, "openclaw.json");
    fs.writeFileSync(
      path.join(root, "openclaw.json"),
      JSON.stringify({ channels: { telegram: { enabled: true }, discord: { enabled: false } }, web: { searchProvider: "searxng" } }),
    );

    const paperDir = path.join(root, "paper");
    const config = defaultConfig({ files: { calendar: "calendar.json", calendarCommand: "", todos: "todos.json", shopping: "shopping.json", holidayPlanner: "holiday-planner.json", routines: "routines.json" } });
    fs.mkdirSync(paperDir, { recursive: true });
    fs.copyFileSync(calendar, path.join(paperDir, "calendar.json"));

    const r = await discoverResources(paperDir, config, { quick: true });
    expect(r.schema).toBe("openclaw.daily-paper.sources.v1");
    expect(r.workspace.found).toBe(true);
    expect(r.workspace.memoryDays).toBe(2);
    expect(r.workspace.profile.owner).toBe("Sam");
    expect(r.workspace.profile.household.join(" ")).toContain("Partner: Jordan");
    expect(r.workspace.recentTopics.some((t) => t.includes("Winter Fair"))).toBe(true);
    expect(r.config.channels).toEqual(["telegram"]);
    expect(r.config.webSearchProvider).toBe("searxng");
    expect(r.integrations.calendar.status).toBe("available");
    expect(fs.existsSync(path.join(paperDir, "sources.json"))).toBe(true);
  });

  it("reports missing sources instead of failing", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-discover-empty-"));
    process.env.HOME = root;
    fs.mkdirSync(path.join(root, "emptybin"), { recursive: true });
    process.env.PATH = path.join(root, "emptybin");
    process.env.OPENCLAW_WORKSPACE = path.join(root, "nope");
    process.env.OPENCLAW_CONFIG_PATH = path.join(root, "nope.json");
    const r = await discoverResources(path.join(root, "paper"), defaultConfig(), { quick: true, write: false });
    expect(r.workspace.found).toBe(false);
    expect(["available", "partial", "missing"]).toContain(r.integrations.calendar.status);
    expect(r.recommendations.waves).toHaveLength(5);
    expect(r.integrations.images.status).not.toBe("missing");
  });
});
