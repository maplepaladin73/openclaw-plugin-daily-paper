/**
 * House art direction. Kept free of imports so both config and the art backend
 * can use it without a module cycle.
 */
export const HOUSE_STYLE =
  ", vintage newspaper illustration, warm muted palette, clean shapes, " +
  "richly detailed scene, expressive light and atmosphere, painted brush texture, " +
  "layered depth, no signature, no initials, no text, no letters, no words, no signage, no posters, no watermark, family friendly";

export const DOODLE_STYLE =
  ", tiny monochrome ink doodle in the tradition of Mad's Marguerite and Monocle's Monochan: " +
  "black fine-line pen on plain cream #f7efe1 paper, minimal shading, deadpan little scene, " +
  "small figure lots of empty space around it, no text, no speech bubble, no border, no watermark, family friendly";

export type ArtKind = "hero" | "story" | "outing" | "doodle";

export interface ArtSizes {
  hero: [number, number];
  story: [number, number];
  outing: [number, number];
  doodle: [number, number];
}

export const DEFAULT_ART_SIZES: ArtSizes = {
  hero: [1216, 640], // hero band is ~1400x640 with object-fit cover
  story: [512, 320], // thumbnail inside story columns
  outing: [512, 384], // art strip in the outing cards
  doodle: [384, 384], // rendered at 150px squares above the footer
};

export interface ArtConfig {
  /** host = agent's image_generate tool; comfy = local ComfyUI Krea 2 workflow; auto = try comfy, else agent; none = skip art. */
  backend: "host" | "comfy" | "auto" | "none";
  comfyUrl: string;
  workflowPath: string;
  timeoutMs: number;
  /** When true (default), the press fills missing art slots from the bundled stock library. */
  stockFallback: boolean;
  styleSuffix: string;
  doodleStyleSuffix: string;
  sizes: ArtSizes;
}

export function defaultArtConfig(): ArtConfig {
  return {
    backend: "host",
    comfyUrl: process.env.COMFY_URL || "http://127.0.0.1:8188",
    workflowPath: process.env.KREA2_WORKFLOW || "",
    timeoutMs: 240_000,
    stockFallback: true,
    styleSuffix: HOUSE_STYLE,
    doodleStyleSuffix: DOODLE_STYLE,
    sizes: { ...DEFAULT_ART_SIZES },
  };
}

/** Direction for the editorial wave when writing art_prompts. Shared by prompts and docs. */
export const ART_DIRECTION_GUIDE = [
  "Write art prompts the way this paper's illustrator works: one rich paragraph per image, not a list of keywords.",
  "Name the place and time of day, the season and weather, the light source and mood, and 3–4 specific telling details (trees, snow depth, window glow, steam, tracks, siding, a particular door).",
  "Prefer wide, atmospheric establishing scenes for the hero (it is a 16:9 band); small, specific moments for story and outing images; one deadpan tiny scene for each doodle.",
  "Keep everything family-friendly. Never ask for text, letters, signs with words, speech bubbles, logos, or watermarks — the generator cannot spell and the page adds its own type.",
  "No recognizable real people or named characters; if a figure appears, keep it small and generic (a silhouette, a child in a coat, hands in a garden).",
  "Match the real season and weather from wire.json and the holiday items in local.json — winter snow when there is snow, spring mud when there is mud — without forcing holiday imagery the day does not have.",
  "Doodles: one small ink-on-cream scene, lots of empty space, something from today's paper (a thermometer in snow, a library card, a shopping list, a mid-spin dreidel, a snow-laden branch).",
].join("\n");
