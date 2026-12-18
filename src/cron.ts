import fs from "node:fs";
import path from "node:path";
import type { PaperConfig } from "./config.js";
import { readPromptTemplate } from "./editorial.js";
import { packageAsset, runCommand, todayInTz } from "./util.js";

export type WaveName = "wire" | "local" | "editorial" | "art" | "press";

export interface CronSpec {
  wave: WaveName;
  name: string;
  description: string;
  cron: string;
  timezone: string;
  kind: "command" | "agent";
  /** Arguments passed to `openclaw cron add` after the subcommand. */
  args: string[];
  /** Human-readable command preview. */
  preview: string;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function deliveryInstructions(config: PaperConfig): string {
  const channel = config.delivery?.channel?.trim();
  const target = config.delivery?.target?.trim();
  if (channel && target) {
    return (
      `Use the message tool: action="send", channel="${channel}", target="${target}", ` +
      `media="<pngPath>", caption="${config.title} — <date>". ` +
      `Do not send any other text or attachments.`
    );
  }
  return (
    "No delivery channel/target is configured in paper.json. Do not guess a recipient: just report the PNG path, " +
    "and note that delivery.channel + delivery.target must be set for automatic delivery."
  );
}

export function renderPrompt(
  name: "editorial" | "art" | "press",
  config: PaperConfig,
  paperDir: string,
  opts: { forCron?: boolean } = {},
): string {
  let text = readPromptTemplate(name);
  const date = opts.forCron ? "TODAY" : todayInTz(config.timezone);
  text = text
    .replaceAll("{{TITLE}}", config.title)
    .replaceAll("{{PAPER_DIR}}", paperDir)
    .replaceAll("{{TIMEZONE}}", config.timezone)
    .replaceAll("{{DATE}}", date)
    .replaceAll("{{DELIVERY_INSTRUCTIONS}}", deliveryInstructions(config));
  if (opts.forCron) {
    const note = name === "editorial"
      ? `NOTE: TODAY below means the current date in ${config.timezone}. Call daily_paper_brief first and use the date it returns (YYYY-MM-DD) everywhere.\n\n`
      : `NOTE: TODAY below means the current date in ${config.timezone}. Compute it first with exec ` +
        `(\`TZ=${config.timezone} date +%F\`) and use that YYYY-MM-DD everywhere.\n\n`;
    text = note + text;
  }
  return text;
}

export function buildCronSpecs(config: PaperConfig, paperDir: string, openclawBin = "openclaw"): CronSpec[] {
  const dir = path.resolve(paperDir);
  const tz = config.timezone;
  const mkCommand = (wave: "wire" | "local" | "art", description: string, timeoutSeconds = 300): CronSpec => {
    const command = `${openclawBin} daily-paper wave ${wave} --dir ${shellQuote(dir)} --json`;
    return {
      wave,
      name: `Daily Paper — ${wave}`,
      description,
      cron: config.schedule[wave],
      timezone: tz,
      kind: "command",
      args: [
        "add",
        "--name", `Daily Paper — ${wave}`,
        "--description", description,
        "--cron", config.schedule[wave],
        "--tz", tz,
        "--session", "isolated",
        "--command", command,
        "--command-cwd", dir,
        "--declaration-key", `daily-paper:${wave}`,
        "--timeout-seconds", String(timeoutSeconds),
        "--json",
      ],
      preview: `${openclawBin} cron add --name "Daily Paper — ${wave}" --cron "${config.schedule[wave]}" --command ${shellQuote(command)}`,
    };
  };

  const mkAgent = (
    wave: "editorial" | "art" | "press",
    description: string,
    promptName: "editorial" | "art" | "press",
    tools: string[],
    timeoutSeconds: number,
  ): CronSpec => {
    const message = renderPrompt(promptName, config, dir, { forCron: true });
    return {
      wave,
      name: `Daily Paper — ${wave}`,
      description,
      cron: config.schedule[wave],
      timezone: tz,
      kind: "agent",
      args: [
        "add",
        "--name", `Daily Paper — ${wave}`,
        "--description", description,
        "--cron", config.schedule[wave],
        "--tz", tz,
        "--session", "isolated",
        "--message", message,
        "--tools", tools.join(","),
        "--declaration-key", `daily-paper:${wave}`,
        "--timeout-seconds", String(timeoutSeconds),
        "--json",
      ],
      preview: `${openclawBin} cron add --name "Daily Paper — ${wave}" --cron "${config.schedule[wave]}" --message <${promptName} prompt> --tools ${tools.join(",")}`,
    };
  };

  return [
    mkCommand("wire", "Daily Paper: weather + wire inputs"),
    mkCommand("local", "Daily Paper: calendar, routines, to-dos, holiday planner"),
    mkAgent(
      "editorial",
      "Daily Paper: write the day's edition content JSON",
      "editorial",
      ["daily_paper_brief", "web_search", "web_fetch", "daily_paper_save_content"],
      900,
    ),
    config.art?.backend === "comfy"
      ? mkCommand("art", "Daily Paper: generate illustrations (local ComfyUI Krea 2)", 1800)
      : mkAgent(
          "art",
          "Daily Paper: generate illustrations",
          "art",
          ["daily_paper_art_brief", "image_generate", "daily_paper_save_image", "daily_paper_save_content", "daily_paper_art"],
          1200,
        ),
    mkAgent("press", "Daily Paper: render and deliver the edition", "press", ["read", "write", "exec", "message", "daily_paper_render"], 600),
  ];
}

export interface CronInstallResult {
  registered: boolean;
  specs: CronSpec[];
  outputs: Array<{ wave: WaveName; ok: boolean; stdout: string; stderr: string }>;
}

export async function installCronWaves(opts: {
  paperDir: string;
  config: PaperConfig;
  register?: boolean;
  openclawBin?: string;
}): Promise<CronInstallResult> {
  const bin = opts.openclawBin || process.env.OPENCLAW_BIN || "openclaw";
  const specs = buildCronSpecs(opts.config, opts.paperDir, bin);
  if (!opts.register) return { registered: false, specs, outputs: [] };
  const outputs: CronInstallResult["outputs"] = [];
  for (const spec of specs) {
    const r = await runCommand(bin, ["cron", ...spec.args], { timeoutMs: 60_000 });
    outputs.push({ wave: spec.wave, ok: r.code === 0, stdout: r.stdout, stderr: r.stderr });
    if (r.code !== 0) break;
  }
  return { registered: outputs.every((o) => o.ok), specs, outputs };
}

/** Copy a prompt to a temp file so `openclaw daily-paper prompt <wave>` can print it or an installer can inspect it. */
export function materializePrompt(name: "editorial" | "art" | "press", config: PaperConfig, paperDir: string, outFile?: string): string {
  const text = renderPrompt(name, config, paperDir, { forCron: false });
  if (outFile) {
    const dir = path.dirname(outFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(outFile, text, "utf8");
  }
  return text;
}

export function bundledPromptPath(name: "editorial" | "art" | "press"): string {
  return packageAsset("prompts", `${name}.md`);
}
