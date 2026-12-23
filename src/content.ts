export interface HeroContent {
  headline: string;
  body: string;
  tag?: string;
  badge?: string;
}

export interface RailTile {
  title: string;
  body: string;
  icons?: string;
  color?: "coral" | "green" | "purple" | "gold" | "cream" | "teal";
}

export interface StoryContent {
  kicker: string;
  headline: string;
  body: string;
  src?: string;
  image?: string;
}

export interface OutingContent {
  when: string;
  title: string;
  body: string;
  fit?: string;
  image?: string;
}

export interface BoxItem {
  label?: string;
  text: string;
}

export interface MindfulContent {
  /** The day's grounding line ("sentence statement"). */
  sentence: string;
  /** Who the line belongs to (a person, or "Emily"). Never guess a therapist. */
  source?: string;
  exhale?: string;
  smile?: string;
  encouragement?: string;
}

export interface PrimingItem {
  /** Clock time of the appointment, e.g. "10:00". */
  when: string;
  title: string;
  /** Short kind label, e.g. "Therapy", "School run". */
  label?: string;
  /** What to have ready. */
  prepare: string;
  /** The single first action. */
  first_step?: string;
  /** How far off it is: now | within the hour | later this morning | ... */
  proximity?: string;
}

export interface ActivityIdea {
  title: string;
  body: string;
  when?: string;
  fit?: string;
  cost?: string;
  /** Where it is, for real local options. */
  where?: string;
  /** Named source, so a reader can check the listing. */
  src?: string;
}

export interface BoxContent {
  title: string;
  items: BoxItem[];
}

export interface DoodleContent {
  image: string;
  caption?: string;
}

export interface EditionContent {
  hero: HeroContent;
  hero_image?: string;
  rail: RailTile[];
  stories?: StoryContent[];
  outings?: OutingContent[];
  boxes?: BoxContent[];
  /** Daily sentence + pause points + encouragement (deterministic, optional). */
  mindful?: MindfulContent | null;
  /** Suggested family activity ideas — explicitly ideas, never calendar events. */
  together?: ActivityIdea[];
  /** Ahead-of-time priming for the day's real appointments. */
  priming?: PrimingItem[];
  run_sheet?: BoxItem[] | string[];
  horizon?: BoxItem[];
  word?: { term: string; def: string } | null;
  doodles?: DoodleContent[];
  art_prompts?: {
    hero?: string;
    stories?: string[];
    outings?: string[];
    /** A bare prompt, or {prompt, caption} so the sketch can name what it refers to. */
    doodles?: (string | { prompt: string; caption?: string })[];
  };
  signoff?: string;
  tagline?: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

const PLACEHOLDER_RE = /\b(TODO|TBD|PLACEHOLDER|FIXME|LOREM IPSUM|INSERT HERE|SAMPLE TEXT)\b/i;
const TEMPLATE_RE = /\{\{|\}\}/;

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function rejectUnknown(obj: Record<string, unknown>, allowed: string[], pathName: string, errors: string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) errors.push(`${pathName}.${key}: unknown property`);
  }
}

const ROOT_KEYS = [
  "hero",
  "hero_image",
  "rail",
  "stories",
  "outings",
  "boxes",
  "mindful",
  "together",
  "priming",
  "run_sheet",
  "horizon",
  "word",
  "doodles",
  "art_prompts",
  "signoff",
  "tagline",
];

function str(v: unknown, max = 2000): string | null {
  if (typeof v === "number") v = String(v);
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  if (t.length > max) return null;
  return t;
}

function checkText(v: unknown, pathName: string, errors: string[], max = 2000, required = true): void {
  if (v === undefined || v === null) {
    if (required) errors.push(`${pathName}: required`);
    return;
  }
  if (typeof v !== "string") {
    errors.push(`${pathName}: must be a string`);
    return;
  }
  const t = v.trim();
  if (!t) {
    if (required) errors.push(`${pathName}: must not be empty`);
    return;
  }
  if (t.length > max) errors.push(`${pathName}: longer than ${max} characters (${t.length})`);
  if (PLACEHOLDER_RE.test(t)) errors.push(`${pathName}: contains placeholder text`);
  if (TEMPLATE_RE.test(t)) errors.push(`${pathName}: contains template braces`);
}

export function validateContent(content: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObj(content)) {
    return { ok: false, errors: ["content: root must be a JSON object"], warnings };
  }
  rejectUnknown(content, ROOT_KEYS, "content", errors);

  // hero
  if (!isObj(content.hero)) {
    errors.push("hero: required object with headline and body");
  } else {
    rejectUnknown(content.hero, ["headline", "body", "tag", "badge"], "hero", errors);
    checkText(content.hero.headline, "hero.headline", errors, 160);
    // A headline reports the day; it does not assign work (Rob, 2026-12-23).
    // Prompting alone was not enough - a chore headline shipped on 2026-12-23
    // ("do the lane and barn door in daylight"), so the rule is enforced here.
    if (typeof content.hero.headline === "string") {
      const head = content.hero.headline.trim();
      const first = head.split(/\s+/)[0]?.replace(/[.,:;!?"'\u201c\u201d]/g, "").toLowerCase() ?? "";
      const BANNED_OPENERS = [
        "do", "get", "finish", "clear", "fix", "check", "remember",
        "clean", "scrape", "shovel", "haul", "repair", "patch", "call",
      ];
      if (BANNED_OPENERS.includes(first)) {
        errors.push(
          `hero.headline: starts with an instruction verb ("${first}") - a headline ` +
            `reports the day, it does not assign work`,
        );
      }
      if (/\b(barn|eaves|gutter|gutters)\b/i.test(head)) {
        errors.push(
          "hero.headline: leads with property maintenance; put chores in the run sheet or a rail tile",
        );
      }
    }
    checkText(content.hero.body, "hero.body", errors, 900);
    if (content.hero.tag !== undefined) checkText(content.hero.tag, "hero.tag", errors, 40, false);
    if (content.hero.badge !== undefined) checkText(content.hero.badge, "hero.badge", errors, 16, false);
  }
  if (content.hero_image !== undefined) checkText(content.hero_image, "hero_image", errors, 500, false);

  // rail 0-4: honest-size. Padding a quiet day with soft tiles is worse than
  // showing two, or none (the rail collapses and the hero takes the width).
  if (!Array.isArray(content.rail)) {
    errors.push("rail: required array of 0-4 tiles");
  } else if (content.rail.length > 4) {
    errors.push(`rail: at most 4 tiles (got ${content.rail.length})`);
  } else {
    content.rail.forEach((tile, i) => {
      const p = `rail[${i}]`;
      if (!isObj(tile)) {
        errors.push(`${p}: must be an object`);
        return;
      }
      rejectUnknown(tile, ["title", "body", "icons", "color"], p, errors);
      checkText(tile.title, `${p}.title`, errors, 80);
      checkText(tile.body, `${p}.body`, errors, 320);
      if (tile.icons !== undefined) checkText(tile.icons, `${p}.icons`, errors, 64, false);
      if (tile.color !== undefined) checkText(tile.color, `${p}.color`, errors, 20, false);
    });
  }

  // stories 0-6
  if (content.stories !== undefined) {
    if (!Array.isArray(content.stories)) {
      errors.push("stories: must be an array");
    } else {
      if (content.stories.length > 6) errors.push(`stories: at most 6 (got ${content.stories.length})`);
      content.stories.forEach((story, i) => {
        const p = `stories[${i}]`;
        if (!isObj(story)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(story, ["kicker", "headline", "body", "src", "image"], p, errors);
        checkText(story.kicker, `${p}.kicker`, errors, 60);
        checkText(story.headline, `${p}.headline`, errors, 160);
        checkText(story.body, `${p}.body`, errors, 700);
        if (story.src !== undefined) checkText(story.src, `${p}.src`, errors, 160, false);
        if (story.image !== undefined) checkText(story.image, `${p}.image`, errors, 500, false);
      });
    }
  }

  // outings 0-3
  if (content.outings !== undefined) {
    if (!Array.isArray(content.outings)) {
      errors.push("outings: must be an array");
    } else {
      if (content.outings.length > 3) errors.push(`outings: at most 3 (got ${content.outings.length})`);
      content.outings.forEach((outing, i) => {
        const p = `outings[${i}]`;
        if (!isObj(outing)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(outing, ["when", "title", "body", "fit", "image"], p, errors);
        checkText(outing.when, `${p}.when`, errors, 80);
        checkText(outing.title, `${p}.title`, errors, 120);
        checkText(outing.body, `${p}.body`, errors, 500);
        if (outing.fit !== undefined) checkText(outing.fit, `${p}.fit`, errors, 160, false);
        if (outing.image !== undefined) checkText(outing.image, `${p}.image`, errors, 500, false);
      });
    }
  }

  // extra boxes 0-4
  if (content.boxes !== undefined) {
    if (!Array.isArray(content.boxes)) {
      errors.push("boxes: must be an array");
    } else {
      if (content.boxes.length > 4) errors.push(`boxes: at most 4 (got ${content.boxes.length})`);
      content.boxes.forEach((box, i) => {
        const p = `boxes[${i}]`;
        if (!isObj(box)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(box, ["title", "items"], p, errors);
        checkText(box.title, `${p}.title`, errors, 60);
        if (!Array.isArray(box.items) || box.items.length === 0) {
          errors.push(`${p}.items: required non-empty array`);
          return;
        }
        if (box.items.length > 12) errors.push(`${p}.items: at most 12 items`);
        box.items.forEach((item, j) => {
          const q = `${p}.items[${j}]`;
          if (typeof item === "string") {
            checkText(item, q, errors, 300);
            return;
          }
          if (!isObj(item)) {
            errors.push(`${q}: must be a string or {label, text}`);
            return;
          }
          rejectUnknown(item, ["label", "text"], q, errors);
          checkText(item.text, `${q}.text`, errors, 300);
          if (item.label !== undefined) checkText(item.label, `${q}.label`, errors, 60, false);
        });
      });
    }
  }

  // mindful (optional)
  if (content.mindful !== undefined && content.mindful !== null) {
    if (!isObj(content.mindful)) errors.push("mindful: must be an object or null");
    else {
      rejectUnknown(content.mindful, ["sentence", "source", "exhale", "smile", "encouragement"], "mindful", errors);
      checkText(content.mindful.sentence, "mindful.sentence", errors, 220);
      if (content.mindful.source !== undefined) checkText(content.mindful.source, "mindful.source", errors, 60, false);
      for (const k of ["exhale", "smile", "encouragement"] as const) {
        if (content.mindful[k] !== undefined) checkText(content.mindful[k], `mindful.${k}`, errors, 220, false);
      }
    }
  }

  // together: 0-4 activity ideas
  if (content.together !== undefined) {
    if (!Array.isArray(content.together)) errors.push("together: must be an array");
    else {
      if (content.together.length > 4) errors.push(`together: at most 4 ideas (got ${content.together.length})`);
      content.together.forEach((idea, i) => {
        const p = `together[${i}]`;
        if (!isObj(idea)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(idea, ["title", "body", "when", "fit", "cost", "where", "src"], p, errors);
        checkText(idea.title, `${p}.title`, errors, 100);
        checkText(idea.body, `${p}.body`, errors, 300);
        for (const k of ["when", "fit", "cost", "where", "src"] as const) {
          if (idea[k] !== undefined) checkText(idea[k], `${p}.${k}`, errors, 60, false);
        }
      });
    }
  }

  // priming: 0-4 ahead-of-time preparations
  if (content.priming !== undefined) {
    if (!Array.isArray(content.priming)) errors.push("priming: must be an array");
    else {
      if (content.priming.length > 4) errors.push(`priming: at most 4 items (got ${content.priming.length})`);
      content.priming.forEach((item, i) => {
        const p = `priming[${i}]`;
        if (!isObj(item)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(item, ["when", "title", "label", "prepare", "first_step", "proximity"], p, errors);
        checkText(item.when, `${p}.when`, errors, 40);
        checkText(item.title, `${p}.title`, errors, 100);
        checkText(item.prepare, `${p}.prepare`, errors, 300);
        for (const k of ["label", "first_step", "proximity"] as const) {
          if (item[k] !== undefined) checkText(item[k], `${p}.${k}`, errors, 200, false);
        }
      });
    }
  }

  // run_sheet
  if (content.run_sheet !== undefined) {
    if (!Array.isArray(content.run_sheet)) {
      errors.push("run_sheet: must be an array");
    } else {
      if (content.run_sheet.length > 12) errors.push("run_sheet: at most 12 items");
      content.run_sheet.forEach((item, i) => {
        if (typeof item === "string") checkText(item, `run_sheet[${i}]`, errors, 240);
        else if (isObj(item)) {
          rejectUnknown(item, ["label", "text"], `run_sheet[${i}]`, errors);
          checkText(item.text, `run_sheet[${i}].text`, errors, 240);
          if (item.label !== undefined) checkText(item.label, `run_sheet[${i}].label`, errors, 60, false);
        } else errors.push(`run_sheet[${i}]: must be a string or {label, text}`);
      });
    }
  }

  // horizon 0-5
  if (content.horizon !== undefined) {
    if (!Array.isArray(content.horizon)) {
      errors.push("horizon: must be an array");
    } else {
      if (content.horizon.length > 5) errors.push(`horizon: at most 5 (got ${content.horizon.length})`);
      content.horizon.forEach((item, i) => {
        const p = `horizon[${i}]`;
        if (typeof item === "string") {
          checkText(item, p, errors, 240);
          return;
        }
        if (!isObj(item)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(item, ["label", "text"], p, errors);
        checkText(item.label, `${p}.label`, errors, 60);
        checkText(item.text, `${p}.text`, errors, 280);
      });
    }
  }

  // word
  if (content.word !== undefined && content.word !== null) {
    if (!isObj(content.word)) errors.push("word: must be an object or null");
    else {
      rejectUnknown(content.word, ["term", "def"], "word", errors);
      checkText(content.word.term, "word.term", errors, 60);
      checkText(content.word.def, "word.def", errors, 400);
    }
  }

  // doodles 0-4
  if (content.doodles !== undefined) {
    if (!Array.isArray(content.doodles)) errors.push("doodles: must be an array");
    else {
      if (content.doodles.length > 4) errors.push(`doodles: at most 4 (got ${content.doodles.length})`);
      content.doodles.forEach((d, i) => {
        const p = `doodles[${i}]`;
        if (!isObj(d)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        rejectUnknown(d, ["image", "caption"], p, errors);
        checkText(d.image, `${p}.image`, errors, 500);
        if (d.caption !== undefined) checkText(d.caption, `${p}.caption`, errors, 120, false);
      });
    }
  }

  if (content.signoff !== undefined) checkText(content.signoff, "signoff", errors, 120, false);
  if (content.tagline !== undefined) checkText(content.tagline, "tagline", errors, 160, false);

  if (content.art_prompts !== undefined) {
    if (!isObj(content.art_prompts)) {
      errors.push("art_prompts: must be an object");
    } else {
      rejectUnknown(content.art_prompts, ["hero", "stories", "outings", "doodles"], "art_prompts", errors);
      if (content.art_prompts.hero !== undefined) checkText(content.art_prompts.hero, "art_prompts.hero", errors, 2000, false);
      for (const key of ["stories", "outings", "doodles"] as const) {
        const arr = content.art_prompts[key];
        if (arr === undefined) continue;
        if (!Array.isArray(arr)) {
          errors.push(`art_prompts.${key}: must be an array`);
          continue;
        }
        if (arr.length > 8) errors.push(`art_prompts.${key}: at most 8 prompts`);
        arr.forEach((p, i) => {
          const at = `art_prompts.${key}[${i}]`;
          // Doodles may be {prompt, caption} so the sketch can name what it refers to.
          if (key === "doodles" && isObj(p)) {
            rejectUnknown(p, ["prompt", "caption"], at, errors);
            checkText(p.prompt, `${at}.prompt`, errors, 2000);
            if (p.caption !== undefined) checkText(p.caption, `${at}.caption`, errors, 200, false);
            return;
          }
          checkText(p, at, errors, 2000);
        });
      }
    }
  }

  if (errors.length === 0 && Array.isArray(content.stories) && content.stories.length === 0) {
    warnings.push("stories is empty — the stories section will be omitted");
  }
  return { ok: errors.length === 0, errors, warnings };
}

function pickFields(value: unknown, keys: string[]): Record<string, unknown> | undefined {
  if (!isObj(value)) return undefined;
  const out: Record<string, unknown> = {};
  for (const key of keys) if (value[key] !== undefined) out[key] = value[key];
  return out;
}

export function sanitizeContent(content: unknown): EditionContent {
  const c = isObj(content) ? content : {};
  const out: Record<string, unknown> = {};
  if (isObj(c.hero)) out.hero = pickFields(c.hero, ["headline", "body", "tag", "badge"]);
  if (c.hero_image !== undefined) out.hero_image = c.hero_image;
  if (Array.isArray(c.rail)) out.rail = c.rail.map((x) => pickFields(x, ["title", "body", "icons", "color"]));
  if (Array.isArray(c.stories)) out.stories = c.stories.map((x) => pickFields(x, ["kicker", "headline", "body", "src", "image"]));
  if (Array.isArray(c.outings)) out.outings = c.outings.map((x) => pickFields(x, ["when", "title", "body", "fit", "image"]));
  if (Array.isArray(c.boxes)) {
    out.boxes = c.boxes.map((b) => {
      const box = pickFields(b, ["title", "items"]);
      if (box && Array.isArray(box.items)) {
        box.items = box.items.map((item) => (isObj(item) ? pickFields(item, ["label", "text"]) : item));
      }
      return box;
    });
  }
  if (c.mindful === null) out.mindful = null;
  else if (isObj(c.mindful)) out.mindful = pickFields(c.mindful, ["sentence", "source", "exhale", "smile", "encouragement"]);
  if (Array.isArray(c.together)) out.together = c.together.map((x) => pickFields(x, ["title", "body", "when", "fit", "cost", "where", "src"]));
  if (Array.isArray(c.priming)) out.priming = c.priming.map((x) => pickFields(x, ["when", "title", "label", "prepare", "first_step", "proximity"]));
  if (Array.isArray(c.run_sheet)) out.run_sheet = c.run_sheet.map((x) => (isObj(x) ? pickFields(x, ["label", "text"]) : x));
  if (Array.isArray(c.horizon)) out.horizon = c.horizon.map((x) => (isObj(x) ? pickFields(x, ["label", "text"]) : x));
  if (c.word === null) out.word = null;
  else if (isObj(c.word)) out.word = pickFields(c.word, ["term", "def"]);
  if (Array.isArray(c.doodles)) out.doodles = c.doodles.map((x) => pickFields(x, ["image", "caption"]));
  if (isObj(c.art_prompts)) {
    const ap = pickFields(c.art_prompts, ["hero", "stories", "outings", "doodles"]);
    if (ap) {
      for (const key of ["stories", "outings"]) {
        if (Array.isArray(ap[key])) ap[key] = (ap[key] as unknown[]).filter((x) => typeof x === "string");
      }
      // Doodles may be strings or {prompt, caption}; keep both shapes.
      if (Array.isArray(ap.doodles)) {
        ap.doodles = (ap.doodles as unknown[]).filter(
          (x) => typeof x === "string" || (isObj(x) && typeof x.prompt === "string"),
        );
      }
      out.art_prompts = ap;
    }
  }
  if (c.signoff !== undefined) out.signoff = c.signoff;
  if (c.tagline !== undefined) out.tagline = c.tagline;
  return out as unknown as EditionContent;
}

export function normalizeBoxItems(items: unknown): BoxItem[] {
  if (!Array.isArray(items)) return [];
  const out: BoxItem[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      const text = item.trim();
      if (text) out.push({ text });
    } else if (isObj(item)) {
      const text = str(item.text, 500);
      if (!text) continue;
      const label = str(item.label, 100);
      out.push(label ? { label, text } : { text });
    }
  }
  return out;
}

export function normalizeRunSheet(items: unknown): BoxItem[] {
  return normalizeBoxItems(items);
}
