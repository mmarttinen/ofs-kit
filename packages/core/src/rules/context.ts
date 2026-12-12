import type { RawFactory } from "../loader.js";
import { locate, pathToPointer, type ParsedFile, type PathSegment } from "../source.js";

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const isStr = (v: unknown): v is string => typeof v === "string";
export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Where a diagnostic points: a file and, optionally, a path inside its YAML. */
export function at(file: ParsedFile | undefined, path: PathSegment[] = [], key = false) {
  return { ...locate(file, path, { key }), ...(path.length ? { pointer: pathToPointer(path) } : {}) };
}

export interface StageInfo {
  name: string;
  /** YAML path of the stage within factory.yaml. */
  path: PathSegment[];
  data: Obj;
  /** Names of the sibling stages in the same scope. */
  siblings: Set<string>;
  /** Nesting depth: 0 for stages of the root scope. */
  depth: number;
}

/** Indexes shared by the rules. Every field tolerates files that failed to parse or validate. */
export interface RuleContext {
  raw: RawFactory;
  factoryData: Obj | undefined;
  workerNames: Set<string>;
  /** Names of workers whose frontmatter declares workerRole: foreman. */
  foremen: string[];
  /**
   * The blueprint, or undefined when factory.yaml has none or failed to parse;
   * check `factoryData` before reporting that a blueprint is missing.
   */
  blueprint: Obj | undefined;
  /** Every stage in the blueprint, in document order, nested scopes included. */
  stages: StageInfo[];
  stageNames: Set<string>;
}

export function buildContext(raw: RawFactory): RuleContext {
  const factoryData = raw.factory?.data;
  const foremen = [...raw.workers].filter(([, f]) => f.data?.workerRole === "foreman").map(([n]) => n);
  const blueprint = isObj(factoryData?.blueprint) ? factoryData.blueprint : undefined;

  const stages: StageInfo[] = [];
  const collect = (scopeStages: unknown, path: PathSegment[], depth: number) => {
    if (!isObj(scopeStages)) return;
    const siblings = new Set(Object.keys(scopeStages));
    for (const [name, data] of Object.entries(scopeStages)) {
      if (!isObj(data)) continue;
      const stagePath = [...path, name];
      stages.push({ name, path: stagePath, data, siblings, depth });
      if ("stages" in data) collect(data.stages, [...stagePath, "stages"], depth + 1);
    }
  };
  if (blueprint) collect(blueprint.stages, ["blueprint", "stages"], 0);

  return {
    raw,
    factoryData,
    workerNames: new Set(raw.workers.keys()),
    foremen,
    blueprint,
    stages,
    stageNames: new Set(stages.map((s) => s.name)),
  };
}

/** Target stage names of a `to` value: a stage name or a list of `{ stage, when }` edges. */
export function edgeTargets(to: unknown): { target: string; path: PathSegment[] }[] {
  if (isStr(to)) return [{ target: to, path: [] }];
  return asArray(to).flatMap((e, i) => (isObj(e) && isStr(e.stage) ? [{ target: e.stage, path: [i, "stage"] }] : []));
}
