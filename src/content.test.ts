import { describe, expect, it } from "vitest";
import { normalizeBoxItems, sanitizeContent, validateContent } from "./content.js";

describe("validateContent", () => {
  const good = {
    hero: { headline: "A headline", body: "A body that says something useful." },
    rail: [
      { title: "One", body: "First tile" },
      { title: "Two", body: "Second tile" },
    ],
    stories: [{ kicker: "Civic", headline: "A story", body: "Story body" }],
    run_sheet: [{ label: "8:10", text: "Drop-off" }],
    horizon: [{ label: "Thu", text: "Meeting" }],
    word: { term: "hibernal", def: "of winter" },
  };

  it("accepts a valid edition", () => {
    const r = validateContent(good);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it("rejects missing hero", () => {
    const r = validateContent({ rail: good.rail });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("hero"))).toBe(true);
  });

  it("rejects placeholder text", () => {
    const r = validateContent({
      ...good,
      hero: { headline: "TODO write headline", body: "Lorem ipsum dolor" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("placeholder"))).toBe(true);
  });

  it("rejects template braces", () => {
    const r = validateContent({ ...good, word: { term: "test", def: "{{DATE}}" } });
    expect(r.ok).toBe(false);
  });

  it("allows an honest-size rail but caps it at four", () => {
    // A quiet day may show one tile or none rather than padding with filler.
    expect(validateContent({ ...good, rail: [good.rail[0]] }).ok).toBe(true);
    expect(validateContent({ ...good, rail: [] }).ok).toBe(true);
    expect(validateContent({ ...good, rail: [1, 2, 3, 4, 5].map((n) => ({ title: `t${n}`, body: "b" })) }).ok).toBe(false);
  });

  it("caps stories and outings", () => {
    const stories = Array.from({ length: 7 }, (_, i) => ({ kicker: "K", headline: `H${i}`, body: "B" }));
    expect(validateContent({ ...good, stories }).ok).toBe(false);
    const outings = Array.from({ length: 4 }, (_, i) => ({ when: "Today", title: `O${i}`, body: "B" }));
    expect(validateContent({ ...good, outings }).ok).toBe(false);
  });

  it("accepts mindful and together extras", () => {
    const r = validateContent({
      ...good,
      mindful: {
        sentence: "Today I only have to do the next small thing.",
        source: "household member",
        exhale: "One long breath out.",
        smile: "Tell the kids one thing you liked about today.",
        encouragement: "Good days are built out of ordinary ones.",
      },
      together: [
        { title: "Blanket fort and a movie", body: "One film everybody agrees on.", when: "Friday evening", fit: "Fits: younger children", cost: "free" },
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it("rejects mindful without a sentence", () => {
    const r = validateContent({ ...good, mindful: { exhale: "breathe" } });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("mindful.sentence"))).toBe(true);
  });

  it("caps together ideas at four and rejects unknown fields", () => {
    const idea = { title: "T", body: "B" };
    expect(validateContent({ ...good, together: [idea, idea, idea, idea, idea] }).ok).toBe(false);
    expect(validateContent({ ...good, together: [{ ...idea, price: 5 }] }).ok).toBe(false);
  });

  it("accepts priming items and caps them at four", () => {
    const item = { when: "10:00", title: "Chiropractor", prepare: "Card in the wallet.", first_step: "Pocket now." };
    const r = validateContent({ ...good, priming: [item] });
    expect(r.ok).toBe(true);
    expect(validateContent({ ...good, priming: [item, item, item, item, item] }).ok).toBe(false);
    expect(validateContent({ ...good, priming: [{ when: "10:00", title: "X" }] }).ok).toBe(false);
  });

  it("accepts captioned doodle prompts and keeps them through sanitize", () => {
    const r = validateContent({
      ...good,
      art_prompts: {
        hero: "A lane at dusk",
        doodles: [{ prompt: "A small church", caption: "Ste-Anne's last Mass" }, "a bare prompt"],
      },
    });
    expect(r.ok).toBe(true);
    const clean = sanitizeContent({
      ...good,
      art_prompts: { hero: "x", doodles: [{ prompt: "A small church", caption: "Ste-Anne's last Mass" }] },
    });
    expect(clean.art_prompts?.doodles).toHaveLength(1);
  });

  it("rejects a chore-assignment hero headline but allows a reporting one", () => {
    const chore = { ...good, hero: { headline: "Do the lane and barn door in daylight", body: "B" } };
    const r = validateContent(chore);
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes("instruction verb"))).toBe(true);

    const barn = { ...good, hero: { headline: "Gutters before the freeze", body: "B" } };
    expect(validateContent(barn).ok).toBe(false);

    const fine = { ...good, hero: { headline: "A wet Christmas Eve, then the freeze", body: "B" } };
    expect(validateContent(fine).ok).toBe(true);
  });

  it("normalizes box items", () => {
    expect(normalizeBoxItems(["one", { label: "Fri", text: "two" }, { text: "" }, 5])).toEqual([
      { text: "one" },
      { label: "Fri", text: "two" },
    ]);
  });
});
