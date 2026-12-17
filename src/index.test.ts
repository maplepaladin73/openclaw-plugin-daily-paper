import { describe, expect, it } from "vitest";
import entry from "./index.js";

describe("daily-paper plugin entry", () => {
  it("declares the plugin identity", () => {
    expect((entry as any).id).toBe("daily-paper");
    expect((entry as any).name).toBe("Daily Paper");
  });
});
