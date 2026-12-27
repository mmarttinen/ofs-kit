/**
 * The resolved model: a factory after validation, with the SPEC.md §4
 * inheritance chain `workerDefaults` → worker → automation applied. Every
 * worker's and automation's `settings` is what its runs use, with nothing
 * left to look up at a parent level.
 *
 * Types mirror the vendored JSON Schemas. Objects kept as declared (for
 * example MCP servers, network policies, triggers, the blueprint) keep their
 * `x-*` keys in place; resolved objects collect theirs in `extensions`.
 */

/** `x-*` keys of an object. Only a harness's are inherited (see `ResolvedHarness`); the rest are as declared. */
export type Extensions = Record<`x-${string}`, unknown>;

export type WorkerRole = "foreman" | "triage" | "spec" | "implement" | "review" | "verify" | "custom";

export type HarnessAuth =
  | { source: "environment"; secretName?: never; [extension: `x-${string}`]: unknown }
  | { source: "secret"; secretName: string; [extension: `x-${string}`]: unknown };

/** One MCP server: stdio (`command`) or HTTP/SSE (`url`) transport. */
export type McpServer =
  | {
      command: string;
      args?: string[];
      env?: Record<string, string>;
      url?: never;
      headers?: never;
      [extension: `x-${string}`]: unknown;
    }
  | {
      url: string;
      headers?: Record<string, string>;
      command?: never;
      args?: never;
      env?: never;
      [extension: `x-${string}`]: unknown;
    };

/** An empty object `{}` denies all non-platform egress (SPEC.md §5.1). */
export interface NetworkPolicy {
  allowedHosts?: string[];
  deniedHosts?: string[];
  [extension: `x-${string}`]: unknown;
}

/**
 * The harness of a run. `type` and `model` may both be undefined: the
 * runtime's default harness on its default model (`workerDefaults.model`
 * and then `harness: { model: "" }`).
 */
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
  /**
   * `x-*` keys of `harness`, inherited key by key through sparse `harness`
   * overrides (a key set to `null` stays, as `null`). `model: <id>` drops them.
   */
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
  /**
   * The factory repositories prepared eagerly for the run, without duplicates,
   * in declaration order (the worker's, then the automation's).
   */
  requiredRepos: ResolvedRepository[];
}

export interface ResolvedSkill {
  /** The skill directory's path below its `skills/` directory: `style`, or `group/style` when nested. */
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
   * omitted, none for `[]`. `"blueprint"` when the factory has a blueprint,
   * whose graph decides.
   */
  spawnableBy: string[] | "blueprint";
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
  name?: string | null;
  cron: string;
  [extension: `x-${string}`]: unknown;
}

/** `schedule` is present exactly when `provider` is `schedule` and `event` is `cron_fired`. */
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

export interface BlueprintEdge {
  stage: string;
  when: string;
  [extension: `x-${string}`]: unknown;
}

export type BlueprintEdges = string | [BlueprintEdge, ...BlueprintEdge[]];

export interface BlueprintStart {
  to: BlueprintEdges;
  [extension: `x-${string}`]: unknown;
}

export interface BlueprintGate {
  when?: string;
  prompt: string;
  outputs: string;
  [extension: `x-${string}`]: unknown;
}

interface BlueprintStageCommon {
  displayName?: string | null;
  description?: string | null;
  worker: string;
  inputs?: string;
  outputs?: string;
  gates?: Record<string, BlueprintGate>;
  to: BlueprintEdges;
  [extension: `x-${string}`]: unknown;
}

export interface BlueprintLeafStage extends BlueprintStageCommon {
  prompt: string | { file: string; [extension: `x-${string}`]: unknown };
  start?: never;
  stages?: never;
}

export interface BlueprintScopeStage extends BlueprintStageCommon {
  prompt?: never;
  start: BlueprintStart;
  stages: Record<string, BlueprintStage>;
}

export type BlueprintStage = BlueprintLeafStage | BlueprintScopeStage;

/** The blueprint as declared; the Blueprint engine (M3) interprets it. */
export interface Blueprint {
  worker: string;
  start: BlueprintStart;
  stages: Record<string, BlueprintStage>;
  [extension: `x-${string}`]: unknown;
}

export interface Integration {
  type: string;
  [extension: `x-${string}`]: unknown;
}

export interface CloudProviders {
  gcp?: {
    projectNumber: string;
    serviceAccountEmail?: string;
    workloadIdentityFederationPoolId: string;
    workloadIdentityFederationProviderId: string;
    [extension: `x-${string}`]: unknown;
  };
  aws?: { roleArn: string; [extension: `x-${string}`]: unknown };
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
  cloudProviders?: CloudProviders;
  integrations: Integration[];
  blueprint?: Blueprint;
  /** Name of the foreman worker. */
  foreman: string;
  /** By name, in path order. Maps: convert before `JSON.stringify`. */
  workers: Map<string, ResolvedWorker>;
  automations: Map<string, ResolvedAutomation>;
  /** `x-*` keys of factory.yaml. */
  extensions: Extensions;
  /** `x-*` keys of `workerDefaults`, which workers do not inherit. */
  workerDefaultsExtensions: Extensions;
}
