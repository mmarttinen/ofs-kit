import { diag, type Diagnostic } from "../diagnostics.js";
import { asArray, at, isObj, isStr, type RuleContext } from "./context.js";

/** §5.8: suite names, targets, task files and configurations. */
export function benchmarkRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  const names = new Map<string, string>();
  for (const [slug, { suite, tasks }] of ctx.raw.benchmarks) {
    const d = suite?.data;
    if (!suite || !d) continue;

    if (isStr(d.name)) {
      const prev = names.get(d.name);
      if (prev !== undefined) out.push(diag("OFS-5.8-name-duplicate", `Suite name "${d.name}" is already used by benchmarks/${prev}`, at(suite, ["name"])));
      else names.set(d.name, slug);
    }
    if (isStr(d.worker) && !ctx.workerNames.has(d.worker)) {
      out.push(diag("OFS-5.8-worker-unknown", `Worker "${d.worker}" has no workers/${d.worker}/worker.md`, at(suite, ["worker"])));
    }
    if (isStr(d.stage)) {
      if (!ctx.blueprint && ctx.factoryData) out.push(diag("OFS-5.8-stage-without-blueprint", `Suite targets stage "${d.stage}" but factory.yaml has no blueprint`, at(suite, ["stage"])));
      else if (ctx.blueprint && !ctx.stageNames.has(d.stage)) out.push(diag("OFS-5.8-stage-unknown", `Stage "${d.stage}" does not exist in the blueprint`, at(suite, ["stage"])));
    }

    const listed = new Set<string>();
    asArray(d.tasks).forEach((t, i) => {
      if (!isStr(t)) return;
      listed.add(t);
      if (!tasks.has(t)) out.push(diag("OFS-5.8-task-file-missing", `Task "${t}" has no benchmarks/${slug}/tasks/${t}.yaml`, at(suite, ["tasks", i])));
    });
    for (const [task, f] of tasks) {
      if (!listed.has(task)) out.push(diag("OFS-5.8-task-unlisted", `Task file is not listed in benchmarks/${slug}/suite.yaml tasks`, { file: f.file }));
    }

    const configNames = new Set<string>();
    asArray(d.configurations).forEach((c, i) => {
      if (!isObj(c)) return;
      if (isStr(c.name)) {
        if (configNames.has(c.name)) out.push(diag("OFS-5.8-configuration-duplicate", `Configuration name "${c.name}" is used more than once`, at(suite, ["configurations", i, "name"])));
        configNames.add(c.name);
      }
      asArray(c.workers).forEach((w, j) => {
        if (isObj(w) && isStr(w.worker) && !ctx.workerNames.has(w.worker)) {
          out.push(diag("OFS-5.8-configuration-worker-unknown", `Configuration "${String(c.name)}" overrides worker "${w.worker}", which does not exist`, at(suite, ["configurations", i, "workers", j, "worker"])));
        }
      });
    });
  }
  return out;
}
