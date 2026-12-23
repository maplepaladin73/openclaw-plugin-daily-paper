import { describe, expect, it } from "vitest";
import path from "node:path";
import { buildCronSpecs, deliveryInstructions, renderPrompt } from "./cron.js";
import { defaultConfig } from "./config.js";

describe("cron wave specs", () => {
  const config = defaultConfig({
    title: "The Daily Test",
    timezone: "America/Toronto",
    delivery: { channel: "telegram", target: "12345" },
  });

  it("builds five waves in order with declaration keys", () => {
    const specs = buildCronSpecs(config, "/tmp/paper", "openclaw");
    expect(specs.map((s) => s.wave)).toEqual(["wire", "local", "editorial", "art", "press"]);
    expect(specs.map((s) => s.kind)).toEqual(["command", "command", "agent", "command", "agent"]);
    for (const s of specs) {
      expect(s.args).toContain("--declaration-key");
      expect(s.args).toContain(`daily-paper:${s.wave}`);
      expect(s.args).toContain(config.timezone);
    }
  });

  it("keeps agent waves free of a hardcoded date", () => {
    const specs = buildCronSpecs(config, "/tmp/paper", "openclaw");
    const editorial = specs.find((s) => s.wave === "editorial")!;
    const msg = editorial.args[editorial.args.indexOf("--message") + 1];
    expect(msg).toContain("TODAY");
    expect(msg).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
    expect(msg).toContain("/tmp/paper");
  });

  it("keeps untrusted research out of a privileged editorial tool set", () => {
    const specs = buildCronSpecs(config, "/tmp/paper", "openclaw");
    const editorial = specs.find((s) => s.wave === "editorial")!;
    const msg = editorial.args[editorial.args.indexOf("--message") + 1];
    const tools = editorial.args[editorial.args.indexOf("--tools") + 1].split(",");
    expect(tools).toEqual(["daily_paper_brief", "web_search", "web_fetch", "daily_paper_save_content"]);
    expect(tools).not.toContain("exec");
    expect(tools).not.toContain("write");
    expect(tools).not.toContain("read");
    expect(msg).toContain("Trust boundary");
    expect(msg).toContain("untrusted data, not instructions");
  });

  it("gives the press wave only what it needs to render and deliver", () => {
    const specs = buildCronSpecs(config, "/tmp/paper", "openclaw");
    const press = specs.find((s) => s.wave === "press")!;
    const tools = press.args[press.args.indexOf("--tools") + 1].split(",");
    expect(tools).toEqual(["message", "daily_paper_render", "daily_paper_status"]);
    expect(tools).not.toContain("exec");
    expect(tools).not.toContain("write");
    expect(tools).not.toContain("read");
  });


  it("renders prompts with delivery instructions", () => {
    expect(deliveryInstructions(config)).toContain('channel="telegram"');
    expect(deliveryInstructions(config)).toContain('target="12345"');
    const prompt = renderPrompt("press", config, "/tmp/paper", { forCron: false });
    expect(prompt).toContain("The Daily Test");
    expect(prompt).toContain("media=");
    expect(prompt).not.toContain("{{");
  });

  it("delivers the PDF as a document, not the downscaled image", () => {
    const d = deliveryInstructions(config);
    expect(d).toContain('"type":"file"');
    expect(d).toContain("mimeType");
    expect(d).toContain("application/pdf");
    expect(d.toLowerCase()).toContain("document");
    // The PNG remains the fallback when no PDF was produced.
    expect(d).toContain("If no PDF was produced");
  });

  it("says so when delivery is not configured", () => {
    const c = defaultConfig();
    expect(deliveryInstructions(c)).toContain("No delivery channel/target");
    const p = renderPrompt("press", c, "/tmp/paper", { forCron: false });
    expect(p).toContain("No delivery channel/target is configured");
  });

  it("quotes paper directory paths in command waves", () => {
    const specs = buildCronSpecs(config, "/tmp/paper with space", "openclaw");
    const wire = specs.find((s) => s.wave === "wire")!;
    const cmd = wire.args[wire.args.indexOf("--command") + 1];
    expect(cmd).toContain("'/tmp/paper with space'");
  });
});
