import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { compileFactory, type FidelityEntry, type FidelityLevel } from "@ofs-kit/claude-code";
import { ResolverInvariantError, validateFactory } from "@ofs-kit/core";
import { formatDiagnostic } from "./validate.js";
import { writeFiles } from "./write.js";

export interface CompileOptions {
  out: string;
  dryRun?: boolean;
  force?: boolean;
  json?: boolean;
}

const HEADINGS: Record<FidelityLevel, string> = {
  dropped: "Has no effect in Claude Code",
  approximate: "Works, but not exactly as OFS describes",
  action: "Needs something from you",
};

function formatReport(report: FidelityEntry[]): string {
  let text = "";
  for (const level of Object.keys(HEADINGS) as FidelityLevel[]) {
    const entries = report.filter((e) => e.level === level);
    if (entries.length === 0) continue;
    text += `\n${HEADINGS[level]}:\n`;
    for (const e of entries) text += `  - ${e.setting}${e.workers ? ` (${e.workers.join(", ")})` : ""}: ${e.message}\n`;
  }
  return text;
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Quotes an argument for a POSIX shell when it needs it. */
const shellArg = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);

/**
 * Runs `ofs-kit compile`; returns the process exit code: 0 compiled, 1 when
 * the factory is invalid or a file is in the way (nothing is written then),
 * 2 when something cannot be read or written (or on an internal error).
 */
export async function runCompile(
  dir: string,
  options: CompileOptions,
  out: (s: string) => void = (s) => process.stdout.write(s),
  err: (s: string) => void = (s) => process.stderr.write(s),
): Promise<number> {
  const root = resolve(dir);
  const target = resolve(options.out);
  const json = (value: object) => out(`${JSON.stringify({ root, out: target, ...value }, null, 2)}\n`);
  try {
    const validation = await validateFactory(root).catch((e: unknown) => {
      throw e instanceof ResolverInvariantError ? e : new Error(`cannot read factory root ${dir}: ${reason(e)}`);
    });
    const { diagnostics } = validation;
    if (!validation.valid) {
      if (options.json) json({ compiled: false, diagnostics });
      else {
        for (const d of diagnostics) err(`${formatDiagnostic(d)}\n`);
        err(`${dir}: not compiled, because the factory is not valid\n`);
      }
      return 1;
    }
    const info = await stat(target).catch((e: unknown) => {
      throw new Error(`cannot read --out ${options.out}: ${reason(e)}`);
    });
    if (!info.isDirectory()) throw new Error(`--out ${options.out} is not a directory`);

    const { files, report, foreman } = await compileFactory(validation);
    const { changes, conflicts } = await writeFiles(target, files, options);
    const compiled = conflicts.length === 0;
    const run = `claude --agent ${shellArg(foreman)}`;
    if (options.json) {
      json({ compiled, dryRun: options.dryRun === true, diagnostics, changes, conflicts, report, run });
      return compiled ? 0 : 1;
    }

    for (const d of diagnostics) err(`${formatDiagnostic(d)}\n`);
    if (!compiled) {
      for (const c of conflicts) err(`${c.path}: ${c.reason}\n`);
      err(`Nothing was written.${conflicts.every((c) => c.forceable) ? " Use --force to replace them, or delete those no longer produced." : ""}\n`);
      return 1;
    }
    for (const c of changes) if (c.action !== "unchanged") out(`${c.action} ${c.path}\n`);
    const same = changes.filter((c) => c.action === "unchanged").length;
    if (same > 0) out(`${same} file${same === 1 ? "" : "s"} unchanged\n`);
    out(formatReport(report));
    out(options.dryRun ? "\nDry run: nothing was written.\n" : `\nStart the factory from ${options.out} with: ${run}\n`);
    return 0;
  } catch (e) {
    const error = reason(e);
    if (options.json) json({ compiled: false, error });
    else err(`ofs-kit: ${error}\n`);
    return 2;
  }
}
