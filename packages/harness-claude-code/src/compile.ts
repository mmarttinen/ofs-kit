import type { ValidationResult } from "@ofs-kit/core";
import { agentNames, compileAgent, spawnDepth } from "./agents.js";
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
  const skills = await planSkills(factory, raw.files, agents, report);
  const blueprint = factory.blueprint ? await planBlueprint(factory, factory.blueprint, agents, report) : undefined;
  const files = [...factory.workers.values()].map((w) => compileAgent(factory, w, agents, skills.names, blueprint, report));

  report.add("approximate", "worker prompt", "The foreman's prompt replaces Claude Code's own system prompt in the main session. Your CLAUDE.md files still reach every worker.", factory.foreman);
  if (!blueprint) report.spawnDepth("spawnableBy", spawnDepth(factory));
  if (factory.repositories.length > 0) {
    const several = factory.repositories.length > 1;
    const list = factory.repositories.map((r) => `${r.codeForge ? `${r.codeForge}:` : ""}${r.owner}/${r.name}`).join(", ");
    report.add("action", "repositories", `Compile checks out nothing. Start Claude Code in your own checkout of ${several ? "one of these" : "this repository"}: ${list}.`);
    if (several) {
      for (const w of factory.workers.values()) {
        const needs = w.settings.requiredRepos.map((r) => `${r.owner}/${r.name}`);
        if (needs.length > 0) report.add("dropped", "requiredRepos", `The worker needs ${needs.join(", ")}, but sees only the repository you start Claude Code in.`, w.name);
      }
    }
  }
  const used = new Set([...factory.workers.values()].flatMap((w) => w.settings.secrets));
  const unused = factory.secrets.filter((s) => !used.has(s));
  if (unused.length > 0) report.add("dropped", "secrets", `No worker is given the top-level secrets ${unused.join(", ")}; declare them in workerDefaults or a worker.`);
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
