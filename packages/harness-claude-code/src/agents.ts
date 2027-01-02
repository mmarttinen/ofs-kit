import type { McpServer, ResolvedFactory, ResolvedWorker } from "@ofs-kit/core";
import { stringify } from "yaml";
import type { BlueprintPlan } from "./blueprint.js";
import { claimName } from "./names.js";
import type { FidelityReport } from "./report.js";
import type { OutputFile } from "./skills.js";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/** Variables Claude Code itself reads its credentials from. */
const CREDENTIALS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];

/** The harness type this package compiles for. */
export const HARNESS_TYPE = "claude-code";

/** Worker name → agent name. They differ only for names Claude Code does not accept. */
export function agentNames(factory: ResolvedFactory, report: FidelityReport): Map<string, string> {
  const valid = (n: string) => !n.includes(":") && !n.startsWith("-") && n.length <= 256;
  const taken = new Set([...factory.workers.keys()].filter(valid).map((n) => n.toLowerCase()));
  const names = new Map<string, string>();
  for (const name of factory.workers.keys()) {
    if (valid(name)) {
      names.set(name, name);
      continue;
    }
    const agent = claimName(taken, name.replaceAll(":", "-").replace(/^-+/, "").slice(0, 200) || "worker");
    names.set(name, agent);
    report.add("approximate", "worker name", `Claude Code does not accept the agent name "${name}"; it is compiled as "${agent}".`, name);
  }
  return names;
}

/** How Claude Code writes a server's name in `mcp__<server>` tool names. */
const toolPrefix = (server: string) => `mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}`;

function mcpServer(name: string, server: McpServer, worker: string, report: FidelityReport): Record<string, unknown> {
  report.extensions(`MCP server ${name}`, server, worker);
  const own = Object.fromEntries(Object.entries(server).filter(([k]) => !k.startsWith("x-")));
  if (server.url === undefined) return { type: "stdio", ...own };
  // OFS does not say whether a url is HTTP or SSE. Claude Code tries HTTP first and falls back to SSE.
  return { type: "http", ...own, url: server.url.trim() };
}

/** Workers that `worker` may dispatch in a factory without a blueprint. */
function dispatchable(factory: ResolvedFactory, worker: string): ResolvedWorker[] {
  return [...factory.workers.values()].filter((w) => {
    // An omitted `spawnableBy` means the foreman, which does not make the foreman start itself.
    if (w.name === worker && worker === factory.foreman) return false;
    return w.spawnableBy.includes(worker);
  });
}

/** How many layers below the main session the workers of a factory without a blueprint can end up. */
export function spawnDepth(factory: ResolvedFactory): number {
  const seen = new Set([factory.foreman]);
  let depth = 0;
  for (let layer = [factory.foreman]; ; depth++) {
    layer = layer.flatMap((w) => dispatchable(factory, w).map((d) => d.name)).filter((n) => !seen.has(n) && seen.add(n));
    if (layer.length === 0) return depth;
  }
}

function rosterSection(workers: ResolvedWorker[], agents: Map<string, string>): string {
  return [
    "# Workers you can dispatch",
    "",
    "Hand work to another worker with the Agent tool, naming the worker as `subagent_type`. It cannot see this conversation, so give it everything it needs. Dispatch only these workers:",
    "",
    ...workers.map((w) => `- \`${agents.get(w.name)!}\`: ${describe(w).replace(/\s*\n\s*/g, " ")}`),
  ].join("\n");
}

const describe = (w: ResolvedWorker) => w.description?.trim() || `The factory's ${w.name} worker${w.role === "custom" ? "" : ` (role: ${w.role})`}.`;

function skillsSection(worker: ResolvedWorker, skillNames: Map<string, string>): string | undefined {
  const renamed = worker.skills.filter((s) => skillNames.get(s.dir) !== s.name);
  if (renamed.length === 0) return undefined;
  return [
    "# Your skills",
    "",
    "These skills are installed under another name. When your instructions name the skill on the left, use the one on the right:",
    "",
    ...renamed.map((s) => `- \`${s.name}\`: \`${skillNames.get(s.dir)!}\``),
  ].join("\n");
}

/** Compiles one worker to `.claude/agents/<name>.md`. */
export function compileAgent(
  factory: ResolvedFactory,
  worker: ResolvedWorker,
  agents: Map<string, string>,
  skillNames: Map<string, string>,
  blueprint: BlueprintPlan | undefined,
  report: FidelityReport,
): OutputFile {
  const { settings, name } = worker;
  const { harness } = settings;
  const drop = (setting: string, message: string) => report.add("dropped", setting, message, name);

  const meta: Record<string, unknown> = { name: agents.get(name)!, description: describe(worker) };

  // Harness. A model or effort meant for another harness means nothing here.
  if (harness.type !== undefined && harness.type !== HARNESS_TYPE) {
    drop("harness", `The harness ${harness.type} is not supported; the worker runs on Claude Code instead, without the model, reasoning level and credentials meant for ${harness.type}.`);
  } else {
    if (harness.model !== undefined) meta.model = harness.model;
    const effort = harness.reasoningLevel?.trim().toLowerCase();
    if (effort !== undefined) {
      if (EFFORTS.includes(effort)) meta.effort = effort;
      else drop("harness.reasoningLevel", `Claude Code has no reasoning level "${harness.reasoningLevel}" (it has ${EFFORTS.join(", ")}).`);
    }
    if (harness.auth?.source === "secret" && CREDENTIALS.includes(harness.auth.secretName)) {
      report.add("action", "harness.auth", `Set ${harness.auth.secretName} in the environment you start Claude Code from.`, name);
    } else if (harness.auth?.source === "secret") {
      drop("harness.auth", `Claude Code signs in once for all workers, so the secret ${harness.auth.secretName} is not used. Sign in, or set ANTHROPIC_API_KEY, before you start.`);
    }
  }
  if (harness.auth) report.extensions("harness.auth", harness.auth, name);
  if (meta.model === undefined && name !== factory.foreman) {
    report.add("approximate", "harness.model", "With no model of its own, the worker runs on the model of the worker that starts it.", name);
  }
  const someEffort = [...factory.workers.values()].some((w) => w.settings.harness.reasoningLevel !== undefined);
  if (meta.effort === undefined && someEffort && name !== factory.foreman) {
    report.add("approximate", "harness.reasoningLevel", "With no reasoning level of its own, the worker takes on that of the worker that starts it, if that one has any.", name);
  }
  report.extensions("harness", harness.extensions, name);
  report.extensions("the worker", worker.extensions, name);

  // Tools a worker must not have. Subagents inherit the MCP servers of the main session.
  const spawning = blueprint ? "blueprint" : "spawnableBy";
  const denied: string[] = [];
  const team = blueprint ? [] : dispatchable(factory, name);
  if (blueprint ? !blueprint.dispatchers.has(name) : team.length === 0) {
    denied.push("Agent");
    report.add("approximate", spawning, "Workers that may not start other workers have no Agent tool, so they also cannot use Claude Code's built-in subagents.", name);
  } else {
    report.add("approximate", spawning, "The worker is told which workers it may start, but is not prevented from starting others.", name);
  }
  const own = Object.entries(settings.mcpServers);
  for (const other of factory.workers.values()) {
    for (const [server, config] of Object.entries(other.settings.mcpServers)) {
      const mine = settings.mcpServers[server];
      if (mine !== undefined) {
        if (JSON.stringify(mine) !== JSON.stringify(config)) report.add("approximate", "mcpServers", `Several workers define MCP server ${server} differently; a worker may get the main session's definition instead of its own.`, name);
      } else if (own.some(([o]) => toolPrefix(o).startsWith(`${toolPrefix(server)}__`) || toolPrefix(o) === toolPrefix(server))) {
        report.add("approximate", "mcpServers", `MCP server ${server} of another worker cannot be withheld, because its name overlaps one of this worker's own.`, name);
      } else if (!denied.includes(toolPrefix(server))) {
        denied.push(toolPrefix(server));
      }
    }
  }
  if (denied.length > 0) meta.disallowedTools = denied;
  if (own.length > 0) {
    meta.mcpServers = own.map(([server, config]) => ({ [server]: mcpServer(server, config, name, report) }));
    report.add("action", "mcpServers", "Claude Code starts these MCP servers only in a folder you have trusted: run `claude` there once and accept the prompt.", name);
  }

  // Settings Claude Code configuration cannot express.
  if (settings.runner !== undefined) drop("runner", `The runner ${settings.runner} is not used: workers run wherever you start Claude Code, with no sandbox of their own.`);
  if (settings.networkPolicy) drop("networkPolicy", "Network access is not restricted.");
  if (settings.secrets.length > 0) {
    report.add("action", "secrets", `Set ${settings.secrets.join(", ")} in the environment you start Claude Code from. Every worker can read the whole environment.`, name);
  }

  const body = [
    worker.prompt.trim() || `You are the ${name} worker of the ${factory.name} factory.`,
    blueprint?.sections.get(name),
    team.length > 0 ? rosterSection(team, agents) : undefined,
    skillsSection(worker, skillNames),
  ].filter((s) => s !== undefined);
  const text = [
    "---",
    `# Generated by ofs-kit from ${worker.file}. Edit the factory and compile again; do not edit this file.`,
    `${stringify(meta, { lineWidth: 0 })}---`,
    "",
    body.join("\n\n"),
    "",
  ].join("\n");
  return { path: `.claude/agents/${agents.get(name)!}.md`, content: Buffer.from(text), executable: false };
}
