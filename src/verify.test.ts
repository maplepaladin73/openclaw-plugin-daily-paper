import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "./config.js";
import { verifySetup, verifySummary } from "./verify.js";

function fixture(): { paperDir: string; config: ReturnType<typeof defaultConfig> } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-verify-"));
  const paperDir = path.join(root, "paper");
  fs.mkdirSync(paperDir, { recursive: true });
  fs.writeFileSync(
    path.join(paperDir, "calendar.json"),
    JSON.stringify([{ date: "2026-12-17", time: "09:00", title: "Parent council call" }]),
  );
  fs.writeFileSync(
    path.join(paperDir, "todos.json"),
    JSON.stringify({
      items: [
        { text: "Buy saffron for latkes", due: "2026-12-17" },
        { text: "Mail the winter cards" },
        { text: "Already finished", done: true },
      ],
    }),
  );
  fs.writeFileSync(path.join(paperDir, "shopping.json"), JSON.stringify([{ text: "Sour cream" }]));
  fs.writeFileSync(
    path.join(paperDir, "holiday-planner.json"),
    JSON.stringify([{ date: "2026-12-20", title: "Winter Fair", shopping: ["Butter"] }]),
  );
  fs.writeFileSync(path.join(paperDir, "routines.json"), JSON.stringify({ thursday: ["Bus at 08:10"] }));
  fs.writeFileSync(
    path.join(paperDir, "sources.json"),
    JSON.stringify({ generatedAt: "2026-12-17T09:00:00.000Z", workspace: { files: [1, 2], memoryDays: 4, profile: { owner: "Sam" } } }),
  );
  const config = defaultConfig({
    timezone: "America/Toronto",
    delivery: { channel: "telegram", target: "family" },
    render: { chromiumPath: "/bin/true", width: 1400, height: 5200, trim: true },
  });
  return { paperDir, config };
}

describe("verifySetup", () => {
  it("confirms real to-dos, calendar events and lists reach the gathered local data", async () => {
    const { paperDir, config } = fixture();
    const r = await verifySetup({ paperDir, config, date: "2026-12-17", sentinel: "saffron" });
    expect(r.ok).toBe(true);
    expect(r.checks.find((c) => c.id === "todos")?.status).toBe("pass");
    expect(r.checks.find((c) => c.id === "todos")?.evidence.join(" ")).toContain("Buy saffron");
    expect(r.checks.find((c) => c.id === "calendar")?.status).toBe("pass");
    expect(r.checks.find((c) => c.id === "shopping")?.status).toBe("pass");
    expect(r.checks.find((c) => c.id === "sentinel")?.status).toBe("pass");
    expect(r.sentinel?.found).toBe(true);
    expect(r.sentinel?.where).toContain("to-do list");
    expect(r.gathered.todos).toBe(2);
    expect(fs.existsSync(r.gathered.localPath)).toBe(true);
    const summary = verifySummary(r).join("\n");
    expect(summary).toContain("PASS To-do list");
    expect(summary).toContain("Buy saffron for latkes");
  });

  it("fails a sentinel that is not picked up and warns when a list file is missing", async () => {
    const { paperDir, config } = fixture();
    fs.rmSync(path.join(paperDir, "todos.json"));
    const r = await verifySetup({ paperDir, config, date: "2026-12-17", sentinel: "missing item" });
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.id === "todos")?.status).toBe("warn");
    expect(r.checks.find((c) => c.id === "sentinel")?.status).toBe("fail");
  });

  it("explains when a sentinel is in a list file but beyond the eight-item paper cap", async () => {
    const { paperDir, config } = fixture();
    fs.writeFileSync(
      path.join(paperDir, "todos.json"),
      JSON.stringify({ items: Array.from({ length: 10 }, (_, i) => ({ text: `Item ${i + 1}` })) }),
    );
    const r = await verifySetup({ paperDir, config, date: "2026-12-17", sentinel: "Item 10" });
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.id === "sentinel")?.detail).toContain("beyond the first 8");
  });
});
