import { describe, expect, it } from "vitest";
import { buildEditionHtml } from "./render.js";
import { defaultConfig } from "./config.js";

const content = {
  hero: { headline: "Lead <headline>", body: "Body & text" },
  rail: [
    { title: "One", body: "Tile one" },
    { title: "Two", body: "Tile two" },
  ],
  stories: [{ kicker: "Civic", headline: "Story", body: "Body", src: "Source" }],
  outings: [],
  boxes: [{ title: "To-Do", items: [{ label: "Fri", text: "Order cover" }] }],
  run_sheet: [{ label: "8:10", text: "Drop-off" }],
  horizon: [{ label: "Thu", text: "Meeting" }],
  word: { term: "hibernal", def: "of winter" },
  doodles: [],
};

describe("buildEditionHtml", () => {
  it("renders masthead, escaped text and extra boxes", () => {
    const config = defaultConfig();
    const { html, warnings } = buildEditionHtml(content as any, config, "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("The Daily Paper");
    expect(html).toContain("Thursday, December 17, 2026");
    expect(html).toContain("Lead &lt;headline&gt;");
    expect(html).toContain("Body &amp; text");
    expect(html).toContain("To-Do");
    expect(html).toContain("Order cover");
    expect(html).toContain("Today&#39;s Run Sheet");
    expect(html).toContain("On The Horizon");
    expect(html).toContain("Word of the Day");
    expect(warnings).toEqual([]);
  });

  it("drops the outings section when there are none", () => {
    const { html } = buildEditionHtml(content as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).not.toContain("Family Day Out");
  });

  it("renders weather when the wire has it", () => {
    const wire = {
      weather: [{ name: "Maplewood", tempC: "-2", desc: "light snow", wind: "wind NW 12 km/h", todayHi: "1", todayLo: "-7" }],
    };
    const { html } = buildEditionHtml(content as any, defaultConfig(), "2026-12-17", wire, { baseDir: "/tmp" });
    expect(html).toContain("-2°C");
    expect(html).toContain("light snow");
    expect(html).toContain("today -7 → 1°C");
  });

  it("warns rather than fails on missing images", () => {
    const c2 = { ...content, hero_image: "does-not-exist.png" };
    const { html, warnings } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("The Daily Paper");
    expect(warnings.some((w) => w.includes("hero_image"))).toBe(true);
  });
});
