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
  run_sheet?: BoxItem[] | string[];
  horizon?: BoxItem[];
  word?: { term: string; def: string } | null;
  doodles?: DoodleContent[];
  art_prompts?: {
    hero?: string;
    stories?: string[];
    outings?: string[];
    doodles?: string[];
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

  // hero
  if (!isObj(content.hero)) {
    errors.push("hero: required object with headline and body");
  } else {
    checkText(content.hero.headline, "hero.headline", errors, 160);
    checkText(content.hero.body, "hero.body", errors, 900);
    if (content.hero.tag !== undefined) checkText(content.hero.tag, "hero.tag", errors, 40, false);
    if (content.hero.badge !== undefined) checkText(content.hero.badge, "hero.badge", errors, 16, false);
  }
  if (content.hero_image !== undefined) checkText(content.hero_image, "hero_image", errors, 500, false);

  // rail 2-4
  if (!Array.isArray(content.rail)) {
    errors.push("rail: required array of 2-4 tiles");
  } else if (content.rail.length < 2 || content.rail.length > 4) {
    errors.push(`rail: must contain 2-4 tiles (got ${content.rail.length})`);
  } else {
    content.rail.forEach((tile, i) => {
      const p = `rail[${i}]`;
      if (!isObj(tile)) {
        errors.push(`${p}: must be an object`);
        return;
      }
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
          checkText(item.text, `${q}.text`, errors, 300);
          if (item.label !== undefined) checkText(item.label, `${q}.label`, errors, 60, false);
        });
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
        checkText(item.label, `${p}.label`, errors, 60);
        checkText(item.text, `${p}.text`, errors, 280);
      });
    }
  }

  // word
  if (content.word !== undefined && content.word !== null) {
    if (!isObj(content.word)) errors.push("word: must be an object or null");
    else {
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
        checkText(d.image, `${p}.image`, errors, 500);
        if (d.caption !== undefined) checkText(d.caption, `${p}.caption`, errors, 120, false);
      });
    }
  }

  if (content.signoff !== undefined) checkText(content.signoff, "signoff", errors, 120, false);
  if (content.tagline !== undefined) checkText(content.tagline, "tagline", errors, 160, false);

  if (errors.length === 0 && Array.isArray(content.stories) && content.stories.length === 0) {
    warnings.push("stories is empty — the stories section will be omitted");
  }
  return { ok: errors.length === 0, errors, warnings };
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
