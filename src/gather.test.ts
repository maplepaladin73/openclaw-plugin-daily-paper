import { describe, expect, it } from "vitest";
import { parseCalendarJson, parseHolidayPlanner, parseIcs, parseListItems, parseMarkdownList, routinesFor } from "./gather.js";

describe("calendar parsers", () => {
  it("parses JSON calendar events and filters by shape", () => {
    const events = parseCalendarJson({
      events: [
        { date: "2026-12-17", time: "8:10", title: "Drop-off" },
        { start: "2026-12-18T18:30:00", summary: "Dinner" },
        { title: "No date" },
      ],
    });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ date: "2026-12-17", title: "Drop-off" });
    expect(events[1].date).toBe("2026-12-18");
  });

  it("parses a minimal ICS", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART:20261217T183000",
      "SUMMARY:Dinner\\, family night",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20261220",
      "SUMMARY:Winter Fair",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const events = parseIcs(ics);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ date: "2026-12-17", title: "Dinner, family night" });
    expect(events[1]).toMatchObject({ date: "2026-12-20", title: "Winter Fair", allDay: true });
  });
});

describe("list parsers", () => {
  it("parses todo items", () => {
    expect(parseListItems([{ text: "Order cover", due: "2026-12-18" }, "Plain item", { done: true, text: "Done" }])).toEqual([
      { text: "Order cover", due: "2026-12-18", done: false },
      { text: "Plain item", due: undefined, done: false },
      { text: "Done", due: undefined, done: true },
    ]);
  });

  it("parses markdown checklists", () => {
    expect(parseMarkdownList("- [ ] Milk\n* [x] Eggs\nnot a bullet")).toEqual([{ text: "Milk" }, { text: "Eggs" }]);
  });
});

describe("holiday planner", () => {
  it("computes days away and filters out past/far items", () => {
    const items = parseHolidayPlanner(
      {
        items: [
          { date: "2026-12-20", title: "Winter Fair", shopping: ["Butter"] },
          { date: "2026-10-01", title: "Past" },
          { date: "2027-06-01", title: "Far away" },
        ],
      },
      "2026-12-17",
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Winter Fair", daysAway: 3, shopping: ["Butter"] });
  });
});

describe("routines", () => {
  it("selects the weekday key", () => {
    const routines = { thursday: ["Bus"], saturday: ["Pancakes"] };
    expect(routinesFor("2026-12-17", routines)).toEqual(["Bus"]);
    expect(routinesFor("2026-12-19", routines)).toEqual(["Pancakes"]);
  });
});
