import { readFileSync } from "node:fs";
import { Command } from "commander";
import { runValidate } from "./validate.js";

/** The CLI's own version, read from its package.json (changesets bumps only that file). */
export const VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

export function createProgram(): Command {
  const program = new Command()
    .name("ofs-kit")
    .description("A toolkit for the Open Factory Spec")
    .version(VERSION);

  program
    .command("validate")
    .description("Load and validate an OFS factory directory")
    .argument("[dir]", "factory root (the directory containing factory.yaml)", ".")
    .option("--json", "print diagnostics as JSON")
    .action(async (dir: string, options: { json?: boolean }) => {
      process.exitCode = await runValidate(dir, options);
    });

  return program;
}
