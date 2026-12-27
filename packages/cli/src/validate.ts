import { resolve } from "node:path";
import { ResolverInvariantError, validateFactory, type Diagnostic } from "@ofs-kit/core";

export interface ValidateOptions {
  json?: boolean;
}

export function formatDiagnostic(d: Diagnostic): string {
  const where = d.file ? `${d.file}${d.line ? `:${d.line}${d.column ? `:${d.column}` : ""}` : ""}` : "(factory)";
  return `${where}: ${d.severity} ${d.code}: ${d.message}`;
}

/**
 * Runs `ofs-kit validate`; returns the process exit code: 0 valid, 1 invalid,
 * 2 when the factory root itself cannot be read (or on an internal error).
 */
export async function runValidate(
  dir: string,
  options: ValidateOptions,
  out: (s: string) => void = (s) => process.stdout.write(s),
  err: (s: string) => void = (s) => process.stderr.write(s),
): Promise<number> {
  const root = resolve(dir);
  let result;
  try {
    result = await validateFactory(root);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (options.json) out(JSON.stringify({ root, valid: false, error }, null, 2) + "\n");
    else if (e instanceof ResolverInvariantError) err(`ofs-kit: ${error}\n`);
    else err(`ofs-kit: cannot read factory root ${dir}: ${error}\n`);
    return 2;
  }
  const { diagnostics, valid } = result;
  if (options.json) {
    out(JSON.stringify({ root, valid, diagnostics }, null, 2) + "\n");
  } else {
    for (const d of diagnostics) out(formatDiagnostic(d) + "\n");
    const errors = diagnostics.filter((d) => d.severity === "error").length;
    const warnings = diagnostics.length - errors;
    out(valid ? `${dir}: valid${warnings ? ` (${warnings} warning${warnings === 1 ? "" : "s"})` : ""}\n` : `${dir}: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}\n`);
  }
  return valid ? 0 : 1;
}
