import type { Diagnostic } from "../diagnostics.js";
import type { RawFactory } from "../loader.js";

/** A cross-file rule: a check JSON Schema cannot express. */
export type Rule = (factory: RawFactory) => Diagnostic[];

const RULES: Rule[] = [];

export function runRules(factory: RawFactory): Diagnostic[] {
  return RULES.flatMap((rule) => rule(factory));
}
