import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "./config.js";
import { applyStockImages, loadStock, pickStock, seasonForDate, stockSummary } from "./stock.js";

describe("stock library", () => {
  it("ships holiday, seasonal and everyday images for every slot kind", () => {
    const stock = loadStock();
    const summary = stockSummary();
    expect(stock.length).toBeGreaterThanOrEqual(48);
    expect(summary.byKind.hero).toBeGreaterThanOrEqual(8);
    expect(summary.byKind.story).toBeGreaterThanOrEqual(6);
    expect(summary.byKind.outing).toBeGreaterThanOrEqual(5);
    expect(summary.byKind.doodle).toBeGreaterThanOrEqual(6);
    expect(summary.holidays).toEqual(expect.arrayContaining(["hanukkah", "shabbat", "christmas", "kwanzaa", "new-year", "autumn"]));
    for (const e of stock) {
      expect(fs.existsSync(path.join("assets", "stock", e.file))).toBe(true);
    }
  });

  it("maps dates to seasons", () => {
    expect(seasonForDate("2026-12-17")).toBe("winter");
    expect(seasonForDate("2026-04-10")).toBe("spring");
    expect(seasonForDate("2026-07-04")).toBe("summer");
    expect(seasonForDate("2026-10-20")).toBe("autumn");
  });

  it("does not pick holiday art for ordinary seasonal prompts", () => {
    // "street" contains "tree" and "snow" tags winter; neither is a Christmas hint.
    const street = pickStock({ kind: "hero", query: "a quiet street under fresh snow", date: "2026-12-20" });
    expect(street?.holidays ?? []).toEqual([]);
    const dinner = pickStock({ kind: "story", query: "family dinner table winter evening", date: "2026-12-20" });
    expect(dinner?.holidays ?? []).toEqual([]);
    const quiet = pickStock({ kind: "hero", query: "The house is quiet, the kettle is on, and the week is light.", date: "2026-06-15" });
    expect(quiet?.holidays ?? []).toEqual([]);
  });

  it("matches holiday prompts to holiday images", () => {
    const hanukkah = pickStock({ kind: "hero", query: "A menorah glowing in a snowy window on Hanukkah night", date: "2026-12-17" });
    expect(hanukkah?.holidays).toContain("hanukkah");
    const shabbat = pickStock({ kind: "hero", query: "Friday night Shabbat challah and candles", date: "2026-05-01" });
    expect(shabbat?.holidays).toContain("shabbat");
    const christmas = pickStock({ kind: "outing", query: "Christmas market with lights and wreaths", date: "2026-12-20" });
    expect(christmas?.holidays).toContain("christmas");
    const spring = pickStock({ kind: "hero", query: "A garden path with blossoms", date: "2026-04-10" });
    expect(spring?.seasons).toContain("spring");
    const doodle = pickStock({ kind: "doodle", query: "a tiny dreidel spinning", date: "2026-12-17" });
    expect(doodle?.id).toBe("doodle-dreidel");
    const kwanzaa = pickStock({ kind: "hero", query: "A kinara with seven candles on a mkeka mat for Kwanzaa", date: "2026-12-27" });
    expect(kwanzaa?.holidays).toContain("kwanzaa");
    const karamu = pickStock({ kind: "story", query: "A family Kwanzaa karamu feast with a unity cup", date: "2026-12-28" });
    expect(karamu?.holidays).toContain("kwanzaa");
    const gingerbread = pickStock({ kind: "story", query: "Gingerbread cookies and a little house in the kitchen at Christmas", date: "2026-12-20" });
    expect(gingerbread?.id).toBe("story-christmas-gingerbread");
    const kinara = pickStock({ kind: "doodle", query: "a tiny kinara with candles", date: "2026-12-27" });
    expect(kinara?.id).toBe("doodle-kinara");
  });

  it("fills every missing image slot in an edition and copies files into art/", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-stock-"));
    const date = "2026-12-17";
    const editionDir = path.join(root, "editions", date);
    fs.mkdirSync(editionDir, { recursive: true });
    const content = {
      hero: { headline: "Hanukkah candles in the window", body: "A real body about tonight." },
      rail: [
        { title: "One", body: "Tile one" },
        { title: "Two", body: "Tile two" },
      ],
      stories: [{ kicker: "Holiday", headline: "Latkes for supper", body: "A real body." }],
      outings: [{ when: "Sunday", title: "Holiday market", body: "Warm stalls and soup." }],
      art_prompts: {
        hero: "A menorah glowing in a snowy window on Hanukkah night",
        stories: ["A cast-iron skillet of golden potato latkes on a Hanukkah table"],
        outings: ["A holiday market at dusk with lights and stalls in the snow"],
        doodles: ["A tiny dreidel mid-spin with motion lines"],
      },
    };
    fs.writeFileSync(path.join(editionDir, `content-${date}.json`), JSON.stringify(content));
    const config = defaultConfig();
    const r = applyStockImages({ paperDir: root, date, config, save: true });
    expect(r.changed).toBe(true);
    const saved = JSON.parse(fs.readFileSync(path.join(editionDir, `content-${date}.json`), "utf8"));
    expect(saved.hero_image).toMatch(/^art\/hero-hanukkah\.webp$/);
    expect(saved.stories[0].image).toMatch(/^art\/story-hanukkah-latkes\.webp$/);
    expect(saved.outings[0].image).toMatch(/^art\/outing-holiday-market\.webp$/);
    expect(saved.doodles).toHaveLength(2);
    expect(saved.doodles[0].image).toBe("art/doodle-dreidel.webp");
    for (const rel of [saved.hero_image, saved.stories[0].image, saved.outings[0].image, ...saved.doodles.map((d: any) => d.image)]) {
      expect(fs.existsSync(path.join(editionDir, rel))).toBe(true);
    }
    // second call does not overwrite or duplicate
    const again = applyStockImages({ paperDir: root, date, config, save: true });
    expect(again.changed).toBe(false);
    expect(again.applied).toHaveLength(0);
  });

  it("keeps existing generated art and respects stockFallback=false", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dp-stock-keep-"));
    const date = "2026-12-17";
    const editionDir = path.join(root, "editions", date);
    fs.mkdirSync(path.join(editionDir, "art"), { recursive: true });
    fs.writeFileSync(path.join(editionDir, "art", "hero.png"), "not-a-real-png-but-present");
    const content: any = {
      hero: { headline: "Library reopens", body: "A real body about the library reopening." },
      hero_image: "art/hero.png",
      rail: [
        { title: "One", body: "Tile one" },
        { title: "Two", body: "Tile two" },
      ],
    };
    fs.writeFileSync(path.join(editionDir, `content-${date}.json`), JSON.stringify(content));
    const r = applyStockImages({ paperDir: root, date, config: defaultConfig(), save: false });
    expect(r.content.hero_image).toBe("art/hero.png");
    expect(r.applied.some((a) => a.slot === "hero")).toBe(false);
    // second run with stock disabled does not change anything even with a missing hero
    const off = defaultConfig({ art: { ...defaultConfig().art, stockFallback: false } });
    const r2 = applyStockImages({ paperDir: root, date, config: off, save: false });
    expect(r2.changed).toBe(false);
  });
});
