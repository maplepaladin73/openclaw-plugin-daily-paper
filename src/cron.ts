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
      `message="${config.title} — <date> — open the PDF for the full-resolution edition", ` +
      `attachments=[{"type":"file","media":"<pdfPath>","name":"<date>.pdf","mimeType":"application/pdf"}]. ` +
      `Send the PDF as a DOCUMENT, not as an image: chat channels downscale image attachments ` +
      `(OpenClaw caps outbound images at 2048px on the long side), which makes a tall front page ` +
      `unreadable on a phone. The PDF keeps full resolution and zooms. ` +
      `If no PDF was produced, send the PNG instead: media="<pngPath>". ` +
      `Do not send any other text or attachments.`
    );
  }
  return (
    "No delivery channel/target is configured in paper.json. Do not guess a recipient: just report the PNG path, " +
    "and note that delivery.channel + delivery.target must be set for automatic delivery."
  );
}

export function renderPrompt(
  name: "editorial" | "press",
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
      : `NOTE: TODAY below means the current date in ${config.timezone}. Call daily_paper_status first and ` +
        `use the "latest" date it returns when today's edition is current; otherwise pass no date and let ` +
        `daily_paper_render default to today in the paper timezone.\n\n`;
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
    wave: "editorial" | "press",
    description: string,
    promptName: "editorial" | "press",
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
    mkCommand(
      "art",
      config.art?.backend === "comfy"
        ? "Daily Paper: generate illustrations (local ComfyUI Krea 2)"
        : "Daily Paper: generate illustrations when ComfyUI is configured; otherwise use stock fallback",
      1800,
    ),
    mkAgent("press", "Daily Paper: render and deliver the edition", "press", ["message", "daily_paper_render", "daily_paper_status"], 600),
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
export function materializePrompt(name: "editorial" | "press", config: PaperConfig, paperDir: string, outFile?: string): string {
  const text = renderPrompt(name, config, paperDir, { forCron: false });
  if (outFile) {
    const dir = path.dirname(outFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(outFile, text, "utf8");
  }
  return text;
}

export function bundledPromptPath(name: "editorial" | "press"): string {
  return packageAsset("prompts", `${name}.md`);
}
