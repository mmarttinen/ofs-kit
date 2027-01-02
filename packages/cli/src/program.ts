import { readFileSync } from "node:fs";
import { Command } from "commander";
import { runCompile, type CompileOptions } from "./compile.js";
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

  program
    .command("compile")
    .description("Compile a factory to Claude Code agents and skills in a repository")
    .argument("[dir]", "factory root (the directory containing factory.yaml)", ".")
    .requiredOption("--out <repo>", "repository to write .claude/ files to")
    .option("--dry-run", "show what would change without writing anything")
    .option("--force", "replace or delete files in the way, even if ofs-kit did not write them or they were edited since")
    .option("--json", "print the result as JSON")
    .action(async (dir: string, options: CompileOptions) => {
      process.exitCode = await runCompile(dir, options);
    });

  return program;
}
