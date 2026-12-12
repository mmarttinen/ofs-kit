import { diag, type Diagnostic } from "../diagnostics.js";
import { asArray, at, isObj, isStr, type RuleContext } from "./context.js";

/** §5.7: rubric, targets, unique names and labels. */
export function scorerRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  const names = new Map<string, string>();
  for (const [slug, f] of ctx.raw.scorers) {
    const d = f.data;
    if (!d) continue;
    if (f.body !== undefined && f.body.trim() === "") {
      out.push(diag("OFS-5.7-rubric-empty", "The scorer body is its rubric and must not be empty", { file: f.file, ...(f.bodyLine ? { line: f.bodyLine } : {}) }));
    }
    asArray(d.workers).forEach((w, i) => {
      if (isStr(w) && !ctx.workerNames.has(w)) out.push(diag("OFS-5.7-worker-unknown", `Worker "${w}" has no workers/${w}/worker.md`, at(f, ["workers", i])));
    });
    if ("stages" in d && !ctx.blueprint) {
      // Without factory.yaml data we cannot tell whether a blueprint exists.
      if (ctx.factoryData) out.push(diag("OFS-5.7-stage-without-blueprint", "Scorer targets stages but factory.yaml has no blueprint", at(f, ["stages"], true)));
    } else if (ctx.blueprint) {
      asArray(d.stages).forEach((s, i) => {
        if (isStr(s) && !ctx.stageNames.has(s)) out.push(diag("OFS-5.7-stage-unknown", `Stage "${s}" does not exist in the blueprint`, at(f, ["stages", i])));
      });
    }
    if (isStr(d.name)) {
      const prev = names.get(d.name);
      if (prev !== undefined) out.push(diag("OFS-5.7-name-duplicate", `Scorer name "${d.name}" is already used by scorers/${prev}`, at(f, ["name"])));
      else names.set(d.name, slug);
    }

    const labels = asArray(d.labels).filter(isObj);
    const values = new Set<string>();
    asArray(d.labels).forEach((l, i) => {
      if (!isObj(l) || !isStr(l.value)) return;
      if (values.has(l.value)) out.push(diag("OFS-5.7-label-duplicate", `Label value "${l.value}" is used more than once`, at(f, ["labels", i, "value"])));
      values.add(l.value);
    });
    const scores = labels.map((l) => l.score).filter((s): s is number => typeof s === "number");
    if (typeof d.passingScore === "number" && scores.length >= 2) {
      const pass = scores.some((s) => s >= (d.passingScore as number));
      const fail = scores.some((s) => s < (d.passingScore as number));
      if (!pass || !fail) {
        out.push(diag("OFS-5.7-labels-span", `With passingScore ${d.passingScore}, labels need at least one score >= and one score < it (${pass ? "no failing label" : "no passing label"})`, at(f, ["labels"], true)));
      }
    }
  }
  return out;
}
