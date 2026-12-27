/**
 * The resolved model: a factory after validation, with the SPEC.md §4
 * inheritance chain `workerDefaults` → worker → automation applied. Every
 * field is the value a run uses; nothing here needs a parent level to read.
 *
 * Types mirror the vendored JSON Schemas. Objects kept as declared (MCP
 * servers, network policies, triggers) keep their `x-*` keys in place;
 * resolved objects collect theirs in `extensions`.
 */

/** `x-*` keys of a resource, as declared. SPEC.md defines no inheritance for them. */
export type Extensions = Record<`x-${string}`, unknown>;

export type WorkerRole = "foreman" | "triage" | "spec" | "implement" | "review" | "verify" | "custom";

export type HarnessAuth =
  | { source: "environment"; [extension: `x-${string}`]: unknown }
  | { source: "secret"; secretName: string; [extension: `x-${string}`]: unknown };

export interface McpServer {
  /** stdio transport. */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** HTTP or SSE transport. */
  url?: string;
  headers?: Record<string, string>;
  [extension: `x-${string}`]: unknown;
}

/** An empty policy (no hosts listed) denies all non-platform egress. */
export interface NetworkPolicy {
  allowedHosts?: string[];
  deniedHosts?: string[];
  [extension: `x-${string}`]: unknown;
}

export interface ResolvedHarness {
  /**
   * Harness identifier, for example `claude-code`. Undefined selects the
   * runtime's default agent harness, as `model: <id>` does.
   */
  type?: string;
  /** Model identifier. Undefined defers to the harness environment's default (`harness.model: ""`). */
  model?: string;
  reasoningLevel?: string;
  auth?: HarnessAuth;
  /** `x-*` keys of `harness`; like its other fields, each one a level omits is inherited. */
  extensions: Extensions;
}

/** A factory repository, with its forge filled in when `codeForges` lists exactly one. */
export interface ResolvedRepository {
  owner: string;
  name: string;
  codeForge?: string;
  deferred: boolean;
  extensions: Extensions;
}

/** Execution settings of a worker or automation run, after inheritance. */
export interface ResolvedSettings {
  harness: ResolvedHarness;
  /** A name under `runners/`; undefined leaves the choice to the runtime. */
  runner?: string;
  secrets: string[];
  mcpServers: Record<string, McpServer>;
  /** Undefined allows egress: no policy applies. */
  networkPolicy?: NetworkPolicy;
  /** Repositories prepared eagerly for the run, without duplicates, in declaration order. */
  requiredRepos: ResolvedRepository[];
}

export interface ResolvedSkill {
  /** The skill directory's path below its `skills/` directory, for example `style`. */
  name: string;
  /** The skill directory, relative to the factory root. */
  dir: string;
  /** Where it came from: the worker's own `skills/` or the factory-wide one. */
  scope: "worker" | "factory";
}

export interface ResolvedWorker {
  /** Directory name under `workers/`. */
  name: string;
  /** Path of `worker.md`, relative to the factory root. */
  file: string;
  description?: string;
  /** `custom` when omitted or null. */
  role: WorkerRole;
  /**
   * Workers allowed to spawn this one: the foreman when `spawnableBy` is
   * omitted. Undefined when the factory has a blueprint, whose graph decides.
   */
  spawnableBy?: string[];
  settings: ResolvedSettings;
  /** The Markdown body after the frontmatter, unchanged. */
  prompt: string;
  /** Skills the worker sees, by name; a worker skill hides a factory skill of the same name. */
  skills: ResolvedSkill[];
  extensions: Extensions;
}

export type AutomationTarget =
  | { kind: "worker"; worker: string }
  /** `worker` is the stage's worker, whose settings the run uses. */
  | { kind: "stage"; stage: string; worker: string };

export interface InlineSchedule {
  name?: string;
  cron: string;
  [extension: `x-${string}`]: unknown;
}

export interface Trigger {
  provider: string;
  event: string;
  filter?: Record<string, unknown>;
  schedule?: InlineSchedule;
  [extension: `x-${string}`]: unknown;
}

export interface ResolvedAutomation {
  /** Directory name under `automations/`. */
  name: string;
  /** Path of `automation.md`, relative to the factory root. */
  file: string;
  displayName?: string;
  enabled: boolean;
  /** The foreman when the automation names neither `worker` nor `stage`. */
  target: AutomationTarget;
  /**
   * The target worker's settings with the automation's overrides applied;
   * `requiredRepos` adds the automation's to the worker's. A stage target
   * declares no overrides, so it gets the stage worker's settings.
   */
  settings: ResolvedSettings;
  /** The Markdown body after the frontmatter, unchanged. */
  prompt: string;
  triggers: Trigger[];
  extensions: Extensions;
}

export type BlueprintEdges = string | { stage: string; when: string }[];

export interface BlueprintGate {
  when?: string;
  prompt: string;
  outputs: string;
  [extension: `x-${string}`]: unknown;
}

export interface BlueprintStage {
  displayName?: string | null;
  description?: string | null;
  worker: string;
  inputs?: string;
  outputs?: string;
  /** Leaf stages only. */
  prompt?: string | { file: string };
  gates?: Record<string, BlueprintGate>;
  to: BlueprintEdges;
  /** Nested scopes only. */
  start?: { to: BlueprintEdges };
  stages?: Record<string, BlueprintStage>;
  [extension: `x-${string}`]: unknown;
}

/** The blueprint as declared; the Blueprint engine (M3) interprets it. */
export interface Blueprint {
  worker: string;
  start: { to: BlueprintEdges };
  stages: Record<string, BlueprintStage>;
  [extension: `x-${string}`]: unknown;
}

export interface ResolvedFactory {
  /** Absolute path of the factory root. */
  root: string;
  name: string;
  description?: string;
  codeForges: string[];
  repositories: ResolvedRepository[];
  /** Secret names available to the factory. Runs get the names in their own `settings.secrets`. */
  secrets: string[];
  /** Factory-level `mcpServers`, as declared. Runs get theirs from `workerDefaults` down. */
  mcpServers: Record<string, McpServer>;
  /** The default `networkPolicy` of every worker; undefined allows egress. */
  networkPolicy?: NetworkPolicy;
  cloudProviders?: Record<string, unknown>;
  integrations: { type: string; [extension: `x-${string}`]: unknown }[];
  blueprint?: Blueprint;
  /** Name of the foreman worker. */
  foreman: string;
  workers: Map<string, ResolvedWorker>;
  automations: Map<string, ResolvedAutomation>;
  /** `x-*` keys of factory.yaml. */
  extensions: Extensions;
  /** `x-*` keys of `workerDefaults`, which workers do not inherit. */
  workerDefaultsExtensions: Extensions;
}
