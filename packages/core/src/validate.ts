import { compareDiagnostics, type Diagnostic } from "./diagnostics.js";
import { loadFactory, type RawFactory } from "./loader.js";
import type { ResolvedFactory } from "./model.js";
import { resolveFactory } from "./resolve.js";
import { runRules } from "./rules/index.js";
import { validateSchema } from "./schema.js";

interface ValidationCommon {
  factory: RawFactory;
  diagnostics: Diagnostic[];
}

/** `valid` is true when no diagnostic has severity "error"; only then is there a resolved model. */
export type ValidationResult =
  | (ValidationCommon & { valid: true; /** With SPEC.md §4 inheritance applied. */ resolved: ResolvedFactory })
  | (ValidationCommon & { valid: false; resolved?: never });

/**
 * Loads a factory directory and checks it against SPEC.md and the OFS JSON
 * Schemas. When it is valid, also returns its resolved model.
 */
export async function validateFactory(root: string): Promise<ValidationResult> {
  const { factory, diagnostics } = await loadFactory(root);

  if (factory.factory) diagnostics.push(...validateSchema("factory", factory.factory));
  for (const f of factory.workers.values()) diagnostics.push(...validateSchema("worker", f));
  for (const f of factory.automations.values()) diagnostics.push(...validateSchema("automation", f));
  for (const f of factory.runners.values()) diagnostics.push(...validateSchema("runner", f));
  for (const f of factory.webhooks.values()) diagnostics.push(...validateSchema("webhook", f));
  for (const f of factory.scorers.values()) diagnostics.push(...validateSchema("scorer", f));
  for (const s of factory.benchmarks.values()) {
    if (s.suite) diagnostics.push(...validateSchema("benchmark-suite", s.suite));
    for (const t of s.tasks.values()) diagnostics.push(...validateSchema("benchmark-task", t));
  }

  diagnostics.push(...runRules(factory));
  diagnostics.sort(compareDiagnostics);
  const valid = !diagnostics.some((d) => d.severity === "error");
  return valid ? { factory, diagnostics, valid, resolved: resolveFactory(factory) } : { factory, diagnostics, valid };
}
