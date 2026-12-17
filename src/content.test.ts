import { describe, expect, it } from "vitest";
import { normalizeBoxItems, validateContent } from "./content.js";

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

  it("enforces rail bounds", () => {
    expect(validateContent({ ...good, rail: [good.rail[0]] }).ok).toBe(false);
    expect(validateContent({ ...good, rail: [1, 2, 3, 4, 5].map((n) => ({ title: `t${n}`, body: "b" })) }).ok).toBe(false);
  });

  it("caps stories and outings", () => {
    const stories = Array.from({ length: 7 }, (_, i) => ({ kicker: "K", headline: `H${i}`, body: "B" }));
    expect(validateContent({ ...good, stories }).ok).toBe(false);
    const outings = Array.from({ length: 4 }, (_, i) => ({ when: "Today", title: `O${i}`, body: "B" }));
    expect(validateContent({ ...good, outings }).ok).toBe(false);
  });

  it("normalizes box items", () => {
    expect(normalizeBoxItems(["one", { label: "Fri", text: "two" }, { text: "" }, 5])).toEqual([
      { text: "one" },
      { label: "Fri", text: "two" },
    ]);
  });
});
