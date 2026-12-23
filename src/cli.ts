import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { defaultConfig, loadConfig, mergeConfig, initConfig, saveConfig, type PaperConfig } from "./config.js";
import { buildCronSpecs, installCronWaves, renderPrompt } from "./cron.js";
import { version } from "./version.js";
import { discover } from "./waves.js";
import { editionStatus, renderEdition, saveEditionContent } from "./edition.js";
import { demoEdition, runWave } from "./waves.js";
import { defaultRenderDate } from "./render.js";
import type { WaveName } from "./cron.js";
import { todayInTz } from "./util.js";
import { applyStockImages, loadStock, stockSummary } from "./stock.js";
import { verifySetup, verifySummary } from "./verify.js";

function printJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

function fail(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`daily-paper: ${msg}\n`);
  process.exitCode = 1;
  throw err;
}

function dirOpt(cmd: Command): Command {
  return cmd.option("-d, --dir <path>", "Paper directory (default: $DAILY_PAPER_DIR or ~/.openclaw/daily-paper)");
}

export function registerDailyPaperCli(program: Command): void {
  const root = program
    .command("daily-paper")
    .description("Daily Paper — a family newspaper assembled by OpenClaw")
    .version(version);

  dirOpt(
    root
      .command("discover")
      .description("Scan the environment, workspace, sessions, and integrations into sources.json")
      .option("--quick", "Skip network probes")
      .option("--json", "Print JSON"),
  ).action(async (opts: { dir?: string; quick?: boolean; json?: boolean }) => {
    try {
      const r = await discover(opts.dir, { quick: Boolean(opts.quick) });
      if (opts.json) printJson({ paperDir: r.paperDir, sources: r.result });
      else {
        for (const line of r.summary) process.stdout.write(line + "\n");
        process.stdout.write(`sources written: ${path.join(r.paperDir, r.config.sources ?? "sources.json")}\n`);
      }
    } catch (e) {
      process.stderr.write(`daily-paper discover: ${e instanceof Error ? e.message : String(e)}\n`);
      process.exitCode = 1;
    }
  });

  dirOpt(
    root
      .command("install")
      .description("Create paper.json, run discovery, and optionally register the cron waves")
      .option("--title <title>", "Masthead title")
      .option("--edition <label>", "Edition line (e.g. 'Home Edition')")
      .option("--location <city>", "Primary location name")
      .option("--timezone <iana>", "IANA timezone")
      .option("--channel <channel>", "Delivery channel (e.g. telegram, whatsapp)")
      .option("--target <id>", "Delivery target")
      .option("--register", "Register the cron waves with `openclaw cron add`")
      .option("--json", "Print JSON"),
  ).action(
    async (opts: {
      dir?: string;
      title?: string;
      edition?: string;
      location?: string;
      timezone?: string;
      channel?: string;
      target?: string;
      register?: boolean;
      json?: boolean;
    }) => {
      try {
        const overrides: Record<string, unknown> = {};
        if (opts.title) overrides.title = opts.title;
        if (opts.edition) overrides.edition = opts.edition;
        if (opts.location) overrides.location = { name: opts.location };
        if (opts.timezone) overrides.timezone = opts.timezone;
        if (opts.channel || opts.target) overrides.delivery = { channel: opts.channel ?? "", target: opts.target ?? "" };
        const { paperDir, config } = initConfig(opts.dir, overrides as Partial<PaperConfig>);
        if (Object.keys(overrides).length) {
          const merged = mergeConfig(loadConfig(paperDir).config, overrides as Partial<PaperConfig>);
          saveConfig(paperDir, merged);
        }
        const finalCfg = loadConfig(paperDir).config;
        const d = await discover(paperDir, {});
        if (!opts.register) {
          // Keep the user's config for delivery but never store cron output yet.
        }
        const cron = await installCronWaves({ paperDir, config: finalCfg, register: Boolean(opts.register) });
        if (opts.json) {
          printJson({
            paperDir,
            config: finalCfg,
            discovery: d.summary,
            registered: cron.registered,
            cron: cron.specs.map((s) => ({ wave: s.wave, kind: s.kind, cron: s.cron, preview: s.preview })),
            outputs: cron.outputs,
          });
        } else {
          process.stdout.write(`Daily Paper installed in ${paperDir}\n`);
          process.stdout.write(`config: ${path.join(paperDir, "paper.json")}\n`);
          for (const line of d.summary) process.stdout.write(line + "\n");
          process.stdout.write("\nWaves:\n");
          for (const s of cron.specs) process.stdout.write(`  ${s.wave.padEnd(10)} ${s.kind.padEnd(7)} ${s.cron}  (${s.timezone})\n`);
          if (opts.register) {
            process.stdout.write(
              cron.registered
                ? "\nCron waves registered.\n"
                : `\nCron registration did not finish cleanly:\n${cron.outputs.map((o) => `  ${o.wave}: ${o.stderr || o.stdout}`).join("\n")}\n`,
            );
          } else {
            process.stdout.write("\nCron waves were NOT registered. Re-run with --register, or copy the commands from this output to `openclaw cron add`.\n");
            for (const s of cron.specs) process.stdout.write(`  ${s.preview}\n`);
          }
        }
      } catch (e) {
        process.stderr.write(`daily-paper install: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exitCode = 1;
      }
    },
  );

  root
    .command("verify")
    .description("Check that configured to-dos, calendar, lists, renderer, and delivery are picked up by the local wave")
    .option("-d, --dir <path>", "Paper directory")
    .option("--date <YYYY-MM-DD>", "Edition date (default: today in the paper timezone)")
    .option("--sentinel <text>", "Assert that this exact text reaches the gathered paper data")
    .option("--strict", "Exit non-zero on warnings as well as failures")
    .option("--json", "Print JSON")
    .action(
      async (opts: { dir?: string; date?: string; sentinel?: string; strict?: boolean; json?: boolean }) => {
        try {
          const loaded = loadConfig(opts.dir);
          const result = await verifySetup({
            paperDir: loaded.paperDir,
            config: loaded.config,
            date: opts.date,
            sentinel: opts.sentinel,
          });
          if (opts.json) printJson(result);
          else for (const line of verifySummary(result)) process.stdout.write(line + "\n");
          if (!result.ok || (opts.strict && result.counts.warn > 0)) process.exitCode = 1;
        } catch (e) {
          process.stderr.write(`daily-paper verify: ${e instanceof Error ? e.message : String(e)}\n`);
          process.exitCode = 1;
        }
      },
    );

  root
    .command("wave <name>")
    .description("Run one wave: wire | local | editorial | art | press")
    .option("-d, --dir <path>", "Paper directory")
    .option("--date <YYYY-MM-DD>", "Edition date (default: today in the paper timezone)")
    .option("--json", "Print JSON")
    .option("--keep-html", "Keep the intermediate HTML after rendering")
    .action(async (name: string, opts: { dir?: string; date?: string; json?: boolean; keepHtml?: boolean }) => {
      try {
        const wave = name as WaveName;
        if (!["wire", "local", "editorial", "art", "press"].includes(wave)) {
          throw new Error(`Unknown wave "${name}" (expected wire, local, editorial, art, press)`);
        }
        const r = await runWave(wave, { paperDir: opts.dir, date: opts.date, json: opts.json, keepHtml: opts.keepHtml });
        if (opts.json) printJson(r);
        else {
          process.stdout.write(`${r.summary ?? `${wave}: ${r.ok ? "ok" : "not run"}`}\n`);
          if (r.note) process.stdout.write(`${r.note}\n`);
        }
        if (!r.ok) process.exitCode = 2;
      } catch (e) {
        process.stderr.write(`daily-paper wave ${name}: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exitCode = 1;
      }
    });

  root
    .command("content")
    .description("Validate and save an edition content JSON (used by the editorial wave)")
    .option("-d, --dir <path>", "Paper directory")
    .requiredOption("--date <YYYY-MM-DD>", "Edition date")
    .requiredOption("--file <path>", "Content JSON file")
    .option("--force", "Save even if validation fails")
    .option("--json", "Print JSON")
    .action(async (opts: { dir?: string; date: string; file: string; force?: boolean; json?: boolean }) => {
      try {
        const loaded = loadConfig(opts.dir);
        const raw = JSON.parse(fs.readFileSync(opts.file, "utf8"));
        const saved = saveEditionContent(loaded.paperDir, opts.date, raw, { force: Boolean(opts.force) });
        if (opts.json) printJson(saved);
        else {
          process.stdout.write(`saved ${saved.contentPath}\n`);
          for (const w of saved.validation.warnings) process.stdout.write(`warning: ${w}\n`);
        }
      } catch (e) {
        process.stderr.write(`daily-paper content: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exitCode = 1;
      }
    });

  root
    .command("render")
    .description("Render the edition PNG + full-resolution PDF (validate → HTML → headless Chromium)")
    .option("-d, --dir <path>", "Paper directory")
    .option("--date <YYYY-MM-DD>", "Edition date (default: today)")
    .option("--keep-html", "Keep the intermediate HTML")
    .option("--json", "Print JSON")
    .action(async (opts: { dir?: string; date?: string; keepHtml?: boolean; json?: boolean }) => {
      try {
        const loaded = loadConfig(opts.dir);
        const date = opts.date || defaultRenderDate(loaded.config);
        const r = await renderEdition({ paperDir: loaded.paperDir, date, config: loaded.config, keepHtml: Boolean(opts.keepHtml) });
        if (opts.json) printJson(r);
        else {
          process.stdout.write(`png: ${r.pngPath}\n`);
          if (r.pdfPath) process.stdout.write(`pdf: ${r.pdfPath}\n`);
          for (const w of r.warnings) process.stderr.write(`warning: ${w}\n`);
        }
      } catch (e) {
        process.stderr.write(`daily-paper render: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exitCode = 1;
      }
    });

  root
    .command("status")
    .description("Show config, discovery state, and latest edition")
    .option("-d, --dir <path>", "Paper directory")
    .option("--json", "Print JSON")
    .action(async (opts: { dir?: string; json?: boolean }) => {
      const loaded = loadConfig(opts.dir);
      const status = editionStatus(loaded.paperDir, loaded.config);
      if (opts.json) printJson(status);
      else {
        process.stdout.write(`${loaded.config.title} — ${loaded.paperDir}\n`);
        process.stdout.write(`timezone: ${loaded.config.timezone}\n`);
        process.stdout.write(`sources: ${status.sourcesExists ? `present (${status.sourcesGeneratedAt})` : "missing — run `openclaw daily-paper discover`"}\n`);
        const latest = status.latest as { date?: string; pngPath?: string } | null;
        process.stdout.write(latest?.date ? `latest: ${latest.date} — ${latest.pngPath}\n` : "latest: none yet\n");
      }
    });

  root
    .command("prompt <name>")
    .description("Print the rendered agent prompt for a wave (editorial | press)")
    .option("-d, --dir <path>", "Paper directory")
    .action((name: string, opts: { dir?: string }) => {
      if (!["editorial", "press"].includes(name)) {
        process.stderr.write(`daily-paper prompt: unknown prompt "${name}" (expected editorial, press)\n`);
        process.exitCode = 1;
        return;
      }
      const loaded = loadConfig(opts.dir);
      process.stdout.write(renderPrompt(name as "editorial" | "press", loaded.config, loaded.paperDir, { forCron: false }) + "\n");
    });

  root
    .command("cron")
    .description("Print the cron wave specs (never registers unless --register is given)")
    .option("-d, --dir <path>", "Paper directory")
    .option("--register", "Actually register the cron waves")
    .option("--json", "Print JSON")
    .action(async (opts: { dir?: string; register?: boolean; json?: boolean }) => {
      try {
        const loaded = loadConfig(opts.dir);
        if (opts.register) {
          const r = await installCronWaves({ paperDir: loaded.paperDir, config: loaded.config, register: true });
          if (opts.json) printJson(r);
          else process.stdout.write(r.registered ? "cron waves registered\n" : "cron registration failed\n");
          if (!r.registered) process.exitCode = 1;
        } else {
          const specs = buildCronSpecs(loaded.config, loaded.paperDir, process.env.OPENCLAW_BIN || "openclaw");
          if (opts.json) printJson(specs);
          else for (const s of specs) process.stdout.write(`${s.preview}\n`);
        }
      } catch (e) {
        process.stderr.write(`daily-paper cron: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exitCode = 1;
      }
    });

  root
    .command("demo")
    .description("Render a mock-family edition end-to-end (no model, no network)")
    .option("-d, --dir <path>", "Demo directory (default: ./.daily-paper-demo)")
    .option("--date <YYYY-MM-DD>", "Edition date (default: today)")
    .option("--json", "Print JSON")
    .action(async (opts: { dir?: string; date?: string; json?: boolean }) => {
      try {
        const r = await demoEdition({ dir: opts.dir, date: opts.date });
        if (opts.json) printJson({ paperDir: r.paperDir, date: r.date, pngPath: r.pngPath, pdfPath: r.render.pdfPath ?? null, warnings: r.warnings });
        else {
          process.stdout.write(`${r.pngPath}\n`);
          for (const w of r.warnings) process.stderr.write(`warning: ${w}\n`);
        }
      } catch (e) {
        process.stderr.write(`daily-paper demo: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exitCode = 1;
      }
    });

  root
    .command("stock")
    .description("List the bundled stock image library, or apply it to fill missing art in an edition")
    .option("-d, --dir <path>", "Paper directory")
    .option("--date <YYYY-MM-DD>", "Edition date (default: today)")
    .option("--list", "List the stock library (default may be overridden with --apply)")
    .option("--apply", "Fill missing/broken image slots in the edition content from the stock library")
    .option("--json", "Print JSON")
    .action((opts: { dir?: string; date?: string; list?: boolean; apply?: boolean; json?: boolean }) => {
      const loaded = loadConfig(opts.dir);
      if (opts.apply && !opts.list) {
        const date = opts.date || defaultRenderDate(loaded.config);
        const r = applyStockImages({ paperDir: loaded.paperDir, date, config: loaded.config, save: true });
        if (opts.json) printJson({ date, applied: r.applied, changed: r.changed });
        else process.stdout.write(`stock: ${r.applied.length} image(s) applied\n${r.applied.map((a) => `  ${a.slot} -> ${a.id}`).join("\n")}${r.applied.length ? "\n" : ""}`);
        return;
      }
      const entries = loadStock();
      const summary = stockSummary();
      if (opts.json) printJson({ summary, images: entries });
      else {
        process.stdout.write(`stock library: ${summary.count} images — ${Object.entries(summary.byKind).map(([k, v]) => `${v} ${k}`).join(", ")}\n`);
        process.stdout.write(`holidays/themes: ${summary.holidays.join(", ") || "—"}\n`);
        for (const e of entries) process.stdout.write(`  ${e.kind.padEnd(6)} ${e.id.padEnd(24)} ${e.title}\n`);
      }
    });

  root
    .command("today")
    .description("Print today's date in the paper timezone")
    .option("-d, --dir <path>", "Paper directory")
    .action((opts: { dir?: string }) => {
      const loaded = loadConfig(opts.dir);
      process.stdout.write(todayInTz(loaded.config.timezone) + "\n");
    });
}

export function createStandaloneProgram(CommandCtor: typeof Command): Command {
  const program = new CommandCtor();
  program.name("openclaw").description("Daily Paper standalone CLI (mirrors `openclaw daily-paper`)");
  registerDailyPaperCli(program);
  return program;
}
