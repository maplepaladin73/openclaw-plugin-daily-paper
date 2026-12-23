import { describe, expect, it } from "vitest";
import { buildEditionHtml, buildPageDocument, splitHtmlPages } from "./render.js";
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

  it("renders the sentence and pause points when mindful is present", () => {
    const c2 = {
      ...content,
      mindful: {
        sentence: "Today I only have to do the next small thing.",
        source: "household member",
        exhale: "One long breath out.",
        smile: "Say one good thing out loud.",
        encouragement: "Steady is a kind of brave.",
      },
    };
    const { html } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("A sentence for today");
    expect(html).toContain("Today I only have to do the next small thing.");
    expect(html).toContain("household member");
    expect(html).toContain("Time to exhale");
    expect(html).toContain("Time to smile");
    expect(html).toContain("Steady is a kind of brave.");
  });

  it("omits the mindful section entirely when absent", () => {
    const { html } = buildEditionHtml(content as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).not.toContain("A sentence for today");
    expect(html).not.toContain("Time to exhale");
  });

  it("renders activity ideas as ideas, never as appointments", () => {
    const c2 = {
      ...content,
      together: [
        { title: "Blanket fort", body: "Every blanket in the house.", when: "Friday evening", fit: "Fits: younger children" },
      ],
    };
    const { html } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("Together This Week");
    expect(html).toContain("Ideas, not appointments");
    expect(html).toContain("Blanket fort");
  });

  it("renders Before You Go priming with a first step", () => {
    const c2 = {
      ...content,
      priming: [
        { when: "10:00", title: "Chiropractor", label: "Body work", prepare: "Card in the wallet.", first_step: "Put it in your coat pocket now.", proximity: "within the hour" },
      ],
    };
    const { html } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("Before You Go");
    expect(html).toContain("Chiropractor");
    expect(html).toContain("Put it in your coat pocket now.");
    expect(html).toContain("within the hour");
  });

  it("omits the priming section when absent", () => {
    const { html } = buildEditionHtml(content as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).not.toContain("Before You Go");
  });

  it("shows where a local option is and names its source", () => {
    const c2 = {
      ...content,
      together: [
        { title: "Magic of Lights", body: "Drive-through light show.", when: "Nightly to Jan 2", fit: "Fits: all ages", where: "Kanata", src: "wesleycloverparks.com" },
      ],
    };
    const { html } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("Magic of Lights");
    expect(html).toContain("Kanata");
    expect(html).toContain("wesleycloverparks.com");
  });

  it("keeps the sentence card light rather than a dark block", () => {
    const c2 = { ...content, mindful: { sentence: "A line.", source: "Emily" } };
    const { html } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    // The card is cream with a purple spine; the old dark panel used the ink colour.
    expect(html).toContain("#fffaf0");
    expect(html).toMatch(/\.mindful \.sentence\{[^}]*border-left:9px solid var\(--purple\)/);
  });

  it("splits into two complete documents that each keep their own content", () => {
    const c2 = {
      ...content,
      mindful: { sentence: "SENTENCE_ON_BACK_PAGE", source: "Emily" },
    };
    const cfg = defaultConfig({ render: { chromiumPath: "", width: 1400, height: 5200, trim: true, pages: 2 } });
    const { html } = buildEditionHtml(c2 as any, cfg, "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("<!-- PAGEBREAK -->");
    const docs = splitHtmlPages(html);
    expect(docs).toHaveLength(2);
    // Each page is a complete document (one <body>, one <style>) - a nested
    // document rendered page 2 blank on 2026-12-23.
    for (const d of docs) {
      expect(d.match(/<body>/g)).toHaveLength(1);
      expect(d.match(/<html/g)).toHaveLength(1);
    }
    expect(docs[0]).not.toContain("SENTENCE_ON_BACK_PAGE");
    expect(docs[1]).toContain("SENTENCE_ON_BACK_PAGE");
    // Page 1 must not carry the back-page furniture.
    expect(docs[0]).not.toContain("Today&#39;s Run Sheet");
    expect(docs[1].length).toBeGreaterThan(2000);
  });

  it("adds a page footer without re-wrapping the document", () => {
    const doc = `<!DOCTYPE html><html><head><style>x</style></head><body><p>hi</p></body></html>`;
    const out = buildPageDocument(doc, 2);
    expect(out.match(/<body>/g)).toHaveLength(1);
    expect(out.match(/<html/g)).toHaveLength(1);
    expect(out).toContain("page 2");
  });

  it("warns rather than fails on missing images", () => {
    const c2 = { ...content, hero_image: "does-not-exist.png" };
    const { html, warnings } = buildEditionHtml(c2 as any, defaultConfig(), "2026-12-17", null, { baseDir: "/tmp" });
    expect(html).toContain("The Daily Paper");
    expect(warnings.some((w) => w.includes("hero_image"))).toBe(true);
  });
});
