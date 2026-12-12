import { diag, type Diagnostic } from "../diagnostics.js";
import type { ParsedFile, PathSegment } from "../source.js";
import { asArray, at, isObj, isStr, type RuleContext } from "./context.js";

/** §5.2: worker count, the foreman, spawnableBy, and runner references. */
export function workerRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  const { raw } = ctx;

  if (raw.workers.size === 0) {
    out.push(diag("OFS-5.2-no-workers", "No workers found; add workers/<name>/worker.md", {}));
  } else if (ctx.foremen.length === 0 && [...raw.workers.values()].every((f) => f.data)) {
    out.push(diag("OFS-5.2-foreman-count", "No worker declares workerRole: foreman; exactly one must", {}));
  } else if (ctx.foremen.length > 1) {
    for (const name of ctx.foremen) {
      out.push(diag("OFS-5.2-foreman-count", `Worker ${name} is one of ${ctx.foremen.length} foremen (${ctx.foremen.join(", ")}); exactly one is allowed`, at(raw.workers.get(name), ["workerRole"])));
    }
  }

  for (const f of raw.workers.values()) {
    const d = f.data;
    if (!d || !("spawnableBy" in d)) continue;
    if (ctx.blueprint) {
      out.push(diag("OFS-5.2-spawnable-by-with-blueprint", "spawnableBy must not be declared when factory.yaml defines a blueprint", at(f, ["spawnableBy"], true)));
    }
    asArray(d.spawnableBy).forEach((name, i) => {
      if (isStr(name) && !ctx.workerNames.has(name)) {
        out.push(diag("OFS-5.2-spawnable-by-unknown", `spawnableBy names worker "${name}", which has no workers/${name}/worker.md`, at(f, ["spawnableBy", i])));
      }
    });
  }

  // Every runner reference, wherever it appears, must name runners/<name>.yaml.
  const checkRunner = (f: ParsedFile | undefined, path: PathSegment[], value: unknown) => {
    if (isStr(value) && !raw.runners.has(value)) {
      out.push(diag("OFS-5.2-runner-missing", `Runner "${value}" not found; expected runners/${value}.yaml`, at(f, path)));
    }
  };
  const fd = ctx.factoryData;
  if (isObj(fd?.workerDefaults)) checkRunner(raw.factory, ["workerDefaults", "runner"], fd.workerDefaults.runner);
  if (isObj(fd?.scorerDefaults)) checkRunner(raw.factory, ["scorerDefaults", "runner"], fd.scorerDefaults.runner);
  for (const group of [raw.workers, raw.automations, raw.scorers]) {
    for (const f of group.values()) checkRunner(f, ["runner"], f.data?.runner);
  }
  for (const s of raw.benchmarks.values()) {
    const cs = s.suite?.data?.correctnessScorer;
    if (isObj(cs)) checkRunner(s.suite, ["correctnessScorer", "runner"], cs.runner);
  }
  return out;
}
