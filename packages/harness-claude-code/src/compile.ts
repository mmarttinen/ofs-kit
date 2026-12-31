import type { ValidationResult } from "@ofs-kit/core";
import { agentNames, compileAgent } from "./agents.js";
import { planBlueprint } from "./blueprint.js";
import { FidelityReport, type FidelityEntry } from "./report.js";
import { planSkills, type OutputFile } from "./skills.js";

export interface CompileResult {
  /** Files for the target repository, by path. */
  files: OutputFile[];
  /** Everything that did not carry over exactly. */
  report: FidelityEntry[];
  /** Name of the agent to run as the main session: `claude --agent <foreman>`. */
  foreman: string;
}

/**
 * Compiles a valid factory to Claude Code configuration: every worker, the
 * foreman included, becomes an agent in `.claude/agents/`, and skills go to
 * `.claude/skills/`. Reads the factory's files but writes nothing.
 */
export async function compileFactory(source: ValidationResult & { valid: true }): Promise<CompileResult> {
  const { factory: raw, resolved: factory } = source;
  const report = new FidelityReport();

  const agents = agentNames(factory, report);
  const skills = await planSkills(factory, raw.files, report);
  const blueprint = factory.blueprint ? await planBlueprint(factory, factory.blueprint, agents, report) : undefined;
  const files = [...factory.workers.values()].map((w) => compileAgent(factory, w, agents, skills.names, blueprint, report));

  report.add("approximate", "worker prompt", "The foreman's prompt replaces Claude Code's own system prompt in the main session. Your CLAUDE.md files still reach every worker.", factory.foreman);
  if (factory.repositories.length > 1) {
    report.add("dropped", "repositories", `The factory has ${factory.repositories.length} repositories; workers see only the one you start Claude Code in.`);
  }
  if (Object.keys(factory.mcpServers).length > 0) {
    report.add("dropped", "mcpServers", "The top-level mcpServers of factory.yaml reach no worker; declare them in workerDefaults.");
  }
  if (factory.cloudProviders) report.add("dropped", "cloudProviders", "Cloud identity federation is not set up.");
  for (const i of factory.integrations) report.add("dropped", "integrations", `The integration ${i.type} is not set up.`);
  for (const [setting, resources] of [["automations", raw.automations], ["webhooks", raw.webhooks], ["scorers", raw.scorers], ["benchmarks", raw.benchmarks]] as const) {
    if (resources.size > 0) report.add("dropped", setting, `Not compiled: ${[...resources.keys()].join(", ")}.`);
  }
  report.extensions("factory.yaml", factory.extensions);
  report.extensions("workerDefaults", factory.workerDefaultsExtensions);
  for (const r of factory.repositories) report.extensions(`repository ${r.owner}/${r.name}`, r.extensions);

  return {
    files: [...files, ...skills.files].sort((a, b) => (a.path < b.path ? -1 : 1)),
    report: report.entries(),
    foreman: agents.get(factory.foreman)!,
  };
}
