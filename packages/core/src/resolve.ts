import type { RawFactory } from "./loader.js";
import type {
  AutomationTarget,
  Blueprint,
  BlueprintStage,
  Extensions,
  HarnessAuth,
  McpServer,
  NetworkPolicy,
  ResolvedAutomation,
  ResolvedFactory,
  ResolvedHarness,
  ResolvedRepository,
  ResolvedSettings,
  ResolvedSkill,
  ResolvedWorker,
  Trigger,
  WorkerRole,
} from "./model.js";
import { compareStrings } from "./diagnostics.js";
import { forgeOf, matchRequiredRepo } from "./repos.js";
import type { ParsedFile } from "./source.js";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const clone = <T>(v: unknown): T => structuredClone(v) as T;

function extensionsOf(data: Obj): Extensions {
  const out: Extensions = {};
  for (const [k, v] of Object.entries(data)) if (k.startsWith("x-")) out[k as `x-${string}`] = clone(v);
  return out;
}

/** Settings of one level of the chain: `workerDefaults`, a worker or an automation. */
type Level = Partial<Record<"model" | "harness" | "runner" | "secrets" | "mcpServers" | "networkPolicy", unknown>>;

/**
 * Applies one level's `model` or `harness` to the inherited harness (SPEC.md §4).
 *
 * - `model: <id>` selects `<id>` on the runtime's default harness and drops
 *   whatever the inherited harness set (reasoningLevel, auth, x- keys).
 * - `harness` is a sparse override: `type` and `model` inherit when omitted
 *   or null; `model: ""` defers to the harness environment's default;
 *   `reasoningLevel` and `auth` clear on null (and `reasoningLevel` on "").
 */
function applyHarness(base: ResolvedHarness, level: Level): ResolvedHarness {
  if (isStr(level.model)) return { model: level.model, extensions: {} };
  const h = level.harness;
  if (!isObj(h)) return structuredClone(base);
  const next: ResolvedHarness = { ...structuredClone(base), extensions: { ...base.extensions, ...extensionsOf(h) } };
  if (isStr(h.type)) next.type = h.type;
  if (isStr(h.model)) {
    if (h.model === "") delete next.model;
    else next.model = h.model;
  }
  if ("reasoningLevel" in h) {
    if (isStr(h.reasoningLevel) && h.reasoningLevel !== "") next.reasoningLevel = h.reasoningLevel;
    else delete next.reasoningLevel;
  }
  if ("auth" in h) {
    if (isObj(h.auth)) next.auth = clone<HarnessAuth>(h.auth);
    else delete next.auth;
  }
  return next;
}

/**
 * Applies one level's overrides to inherited settings. `runner` and
 * `networkPolicy` inherit on null; `secrets` and `mcpServers` replace the
 * inherited value whole. `requiredRepos` is handled by the caller.
 */
function applyLevel(base: ResolvedSettings, level: Level): ResolvedSettings {
  const next: ResolvedSettings = { ...structuredClone(base), harness: applyHarness(base.harness, level) };
  if (isStr(level.runner)) next.runner = level.runner;
  if (Array.isArray(level.secrets)) next.secrets = clone<string[]>(level.secrets);
  if (isObj(level.mcpServers)) next.mcpServers = clone<Record<string, McpServer>>(level.mcpServers);
  if (isObj(level.networkPolicy)) next.networkPolicy = clone<NetworkPolicy>(level.networkPolicy);
  return next;
}

function findStage(stages: Record<string, BlueprintStage> | undefined, name: string): BlueprintStage | undefined {
  for (const [key, stage] of Object.entries(stages ?? {})) {
    if (key === name) return stage;
    const nested = findStage(stage.stages, name);
    if (nested) return nested;
  }
  return undefined;
}

/** Skill directories (those holding a SKILL.md) below `prefix`, keyed by their path below it. */
function skillsUnder(files: ReadonlySet<string>, prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of files) {
    if (!f.startsWith(prefix) || !f.endsWith("/SKILL.md")) continue;
    const name = f.slice(prefix.length, -"/SKILL.md".length);
    if (name !== "") out.set(name, `${prefix}${name}`);
  }
  return out;
}

class InvalidFactoryError extends Error {
  constructor(detail: string) {
    super(`resolveFactory needs a factory that validated without errors: ${detail}`);
  }
}

function dataOf(f: ParsedFile): Obj {
  if (!f.data) throw new InvalidFactoryError(`${f.file} did not parse`);
  return f.data;
}

/**
 * Builds the resolved model of a factory: SPEC.md §4 inheritance applied
 * along `workerDefaults` → worker → automation.
 *
 * Internal: callers get the result as `validateFactory().resolved`. The
 * factory must have validated without errors, since this trusts the shapes
 * the schemas promise; the checks that throw here are assertions only.
 */
export function resolveFactory(raw: RawFactory): ResolvedFactory {
  if (!raw.factory) throw new InvalidFactoryError("no factory.yaml");
  const fd = dataOf(raw.factory);
  if (!isObj(fd.workerDefaults)) throw new InvalidFactoryError("factory.yaml has no workerDefaults");
  const workerDefaults = fd.workerDefaults;

  const forges = Array.isArray(fd.codeForges) ? (fd.codeForges as string[]) : [];
  const rawRepos = Array.isArray(fd.repositories) ? (fd.repositories as Obj[]) : [];
  const repositories: ResolvedRepository[] = rawRepos.map((r) => {
    const forge = forgeOf(r, forges);
    return {
      owner: r.owner as string,
      name: r.name as string,
      ...(forge !== undefined ? { codeForge: forge } : {}),
      deferred: r.deferred === true,
      extensions: extensionsOf(r),
    };
  });

  /** requiredRepos entries resolved to factory repositories, appended to `into` without duplicates. */
  const addRequired = (into: ResolvedRepository[], f: ParsedFile, entries: unknown) => {
    for (const e of Array.isArray(entries) ? (entries as Obj[]) : []) {
      const ref = { owner: e.owner as string, name: e.name as string, ...(isStr(e.codeForge) ? { codeForge: e.codeForge } : {}) };
      const match = matchRequiredRepo(ref, rawRepos, forges);
      if (match.kind !== "match") throw new InvalidFactoryError(`${f.file}: requiredRepos entry ${ref.owner}/${ref.name} is ${match.kind}`);
      const repo = repositories[rawRepos.indexOf(match.repo)]!;
      if (!into.includes(repo)) into.push(repo);
    }
    return into;
  };

  const blueprint = isObj(fd.blueprint) ? clone<Blueprint>(fd.blueprint) : undefined;

  const foremen = [...raw.workers].filter(([, f]) => dataOf(f).workerRole === "foreman").map(([n]) => n);
  if (foremen.length !== 1) throw new InvalidFactoryError(`${foremen.length} workers declare workerRole: foreman`);
  const foreman = foremen[0]!;

  // workerDefaults declares exactly one of model and harness, so it sets the whole harness.
  const defaults = applyLevel(
    {
      harness: { extensions: {} },
      secrets: [],
      mcpServers: {},
      ...(isObj(fd.networkPolicy) ? { networkPolicy: clone<NetworkPolicy>(fd.networkPolicy) } : {}),
      requiredRepos: [],
    },
    workerDefaults,
  );
  const factorySkills = skillsUnder(raw.files, "skills/");

  const workers = new Map<string, ResolvedWorker>();
  for (const [name, f] of raw.workers) {
    const d = dataOf(f);
    const settings = applyLevel(defaults, d);
    settings.requiredRepos = addRequired([], f, d.requiredRepos);

    const skills = new Map<string, ResolvedSkill>();
    for (const [skill, dir] of factorySkills) skills.set(skill, { name: skill, dir, scope: "factory" });
    for (const [skill, dir] of skillsUnder(raw.files, `workers/${name}/skills/`)) skills.set(skill, { name: skill, dir, scope: "worker" });

    workers.set(name, {
      name,
      file: f.file,
      ...(isStr(d.description) ? { description: d.description } : {}),
      role: isStr(d.workerRole) ? (d.workerRole as WorkerRole) : "custom",
      ...(blueprint ? {} : { spawnableBy: Array.isArray(d.spawnableBy) ? clone<string[]>(d.spawnableBy) : [foreman] }),
      settings,
      prompt: f.body ?? "",
      skills: [...skills.values()].sort((a, b) => compareStrings(a.name, b.name)),
      extensions: extensionsOf(d),
    });
  }

  const automations = new Map<string, ResolvedAutomation>();
  for (const [name, f] of raw.automations) {
    const d = dataOf(f);
    let target: AutomationTarget;
    if (isStr(d.stage)) {
      const stage = findStage(blueprint?.stages, d.stage);
      if (!stage) throw new InvalidFactoryError(`${f.file}: stage ${d.stage} does not exist`);
      target = { kind: "stage", stage: d.stage, worker: stage.worker };
    } else {
      target = { kind: "worker", worker: isStr(d.worker) ? d.worker : foreman };
    }
    const worker = workers.get(target.worker);
    if (!worker) throw new InvalidFactoryError(`${f.file}: worker ${target.worker} does not exist`);
    const settings = applyLevel(worker.settings, d);
    settings.requiredRepos = addRequired([...worker.settings.requiredRepos], f, d.requiredRepos);

    automations.set(name, {
      name,
      file: f.file,
      ...(isStr(d.displayName) ? { displayName: d.displayName } : {}),
      enabled: d.enabled !== false,
      target,
      settings,
      prompt: f.body ?? "",
      triggers: clone<Trigger[]>(d.triggers),
      extensions: extensionsOf(d),
    });
  }

  return {
    root: raw.root,
    name: fd.name as string,
    ...(isStr(fd.description) ? { description: fd.description } : {}),
    codeForges: [...forges],
    repositories,
    secrets: Array.isArray(fd.secrets) ? clone<string[]>(fd.secrets) : [],
    mcpServers: isObj(fd.mcpServers) ? clone<Record<string, McpServer>>(fd.mcpServers) : {},
    ...(isObj(fd.networkPolicy) ? { networkPolicy: clone<NetworkPolicy>(fd.networkPolicy) } : {}),
    ...(isObj(fd.cloudProviders) ? { cloudProviders: clone<Record<string, unknown>>(fd.cloudProviders) } : {}),
    integrations: Array.isArray(fd.integrations) ? clone<ResolvedFactory["integrations"]>(fd.integrations) : [],
    ...(blueprint ? { blueprint } : {}),
    foreman,
    workers,
    automations,
    extensions: extensionsOf(fd),
    workerDefaultsExtensions: extensionsOf(workerDefaults),
  };
}
