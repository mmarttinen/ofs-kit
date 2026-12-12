import type { Diagnostic } from "../diagnostics.js";
import type { RawFactory } from "../loader.js";
import { automationRules } from "./automations.js";
import { benchmarkRules } from "./benchmarks.js";
import { blueprintRules } from "./blueprint.js";
import { buildContext, type RuleContext } from "./context.js";
import { factoryRules } from "./factory.js";
import { scorerRules } from "./scorers.js";
import { webhookRules } from "./webhooks.js";
import { workerRules } from "./workers.js";

/** A cross-file rule: a check JSON Schema cannot express. */
export type Rule = (ctx: RuleContext) => Diagnostic[];

const RULES: Rule[] = [factoryRules, workerRules, blueprintRules, automationRules, webhookRules, scorerRules, benchmarkRules];

export function runRules(factory: RawFactory): Diagnostic[] {
  const ctx = buildContext(factory);
  return RULES.flatMap((rule) => rule(ctx));
}
