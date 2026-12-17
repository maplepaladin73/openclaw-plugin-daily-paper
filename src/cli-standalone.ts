#!/usr/bin/env node
import { Command } from "commander";
import { createStandaloneProgram } from "./cli.js";

const program = createStandaloneProgram(Command);
await program.parseAsync([process.argv[0], process.argv[1], "daily-paper", ...process.argv.slice(2)]);
