import { describe, expect, it } from "vitest";
import entry from "./index.js";
import { defaultPaperDir, setPluginDefaultDir } from "./util.js";

describe("daily-paper plugin entry", () => {
  it("declares the plugin identity", () => {
    expect((entry as any).id).toBe("daily-paper");
    expect((entry as any).name).toBe("Daily Paper");
  });

  it("honours the plugin config defaultDir when the environment does not set one", () => {
    const original = process.env.DAILY_PAPER_DIR;
    delete process.env.DAILY_PAPER_DIR;
    try {
      setPluginDefaultDir("/tmp/configured-paper");
      expect(defaultPaperDir()).toBe("/tmp/configured-paper");
      process.env.DAILY_PAPER_DIR = "/tmp/env-paper";
      expect(defaultPaperDir()).toBe("/tmp/env-paper");
    } finally {
      delete process.env.DAILY_PAPER_DIR;
      if (original !== undefined) process.env.DAILY_PAPER_DIR = original;
    }
  });
});
