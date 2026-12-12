import { posix } from "node:path";
import { diag, type Diagnostic } from "../diagnostics.js";
import type { PathSegment } from "../source.js";
import { at, edgeTargets, isObj, isStr, type Obj, type RuleContext } from "./context.js";

/** §5.3: blueprint workers, stage names, prompt files, containment, edges and reachability. */
export function blueprintRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  const bp = ctx.blueprint;
  const file = ctx.raw.factory;
  if (!bp || !file) return out;

  const rootWorker = isStr(bp.worker) ? bp.worker : undefined;
  const rootFile = rootWorker === undefined ? undefined : ctx.raw.workers.get(rootWorker);
  // A worker file that failed to parse may well be the foreman: report nothing then.
  if (rootWorker !== undefined && (!rootFile || rootFile.data) && rootFile?.data?.workerRole !== "foreman") {
    const why = ctx.workerNames.has(rootWorker) ? `worker "${rootWorker}" is not the foreman` : `worker "${rootWorker}" does not exist`;
    out.push(diag("OFS-5.3-root-worker-not-foreman", `blueprint.worker must name the foreman; ${why}`, at(file, ["blueprint", "worker"])));
  }

  // Globally unique stage names.
  const firstSeen = new Map<string, PathSegment[]>();
  for (const s of ctx.stages) {
    const prev = firstSeen.get(s.name);
    if (prev) {
      out.push(diag("OFS-5.3-stage-name-duplicate", `Stage name "${s.name}" is already used at /${prev.join("/")}; stage names must be unique across the blueprint`, at(file, s.path, true)));
    } else firstSeen.set(s.name, s.path);
  }

  for (const s of ctx.stages) {
    const worker = s.data.worker;
    if (isStr(worker) && !ctx.workerNames.has(worker)) {
      out.push(diag("OFS-5.3-stage-worker-unknown", `Stage "${s.name}" uses worker "${worker}", which has no workers/${worker}/worker.md`, at(file, [...s.path, "worker"])));
    }
    const prompt = s.data.prompt;
    if (isObj(prompt) && isStr(prompt.file)) {
      const rel = posix.normalize(prompt.file.replace(/\\/g, "/"));
      const inside = !posix.isAbsolute(rel) && rel !== ".." && !rel.startsWith("../");
      if (!inside) {
        out.push(diag("OFS-5.3-prompt-file-missing", `Prompt file "${prompt.file}" is outside the factory root`, at(file, [...s.path, "prompt", "file"])));
      } else if (!ctx.raw.files.has(rel)) {
        out.push(diag("OFS-5.3-prompt-file-missing", `Prompt file "${prompt.file}" does not exist (symlinks are not followed)`, at(file, [...s.path, "prompt", "file"])));
      }
    }
  }

  // Scopes: containment, edges, reachability.
  const checkScope = (scope: Obj, scopePath: PathSegment[], scopeWorker: string | undefined, ancestors: string[], depth: number) => {
    const stages = isObj(scope.stages) ? scope.stages : {};
    const siblings = new Set(Object.keys(stages));
    let edgeErrors = false;

    const start = isObj(scope.start) ? scope.start : undefined;
    const startTargets = edgeTargets(start?.to);
    for (const { target, path } of startTargets) {
      if (target === "end" || !siblings.has(target)) {
        edgeErrors = true;
        const why = target === "end" ? "start.to must not target end" : `"${target}" is not a stage of this scope`;
        out.push(diag("OFS-5.3-start-target", `${why}; start.to must target sibling stages`, at(file, [...scopePath, "start", "to", ...path])));
      }
    }

    for (const [name, stage] of Object.entries(stages)) {
      if (!isObj(stage)) continue;
      const stagePath = [...scopePath, "stages", name];
      for (const { target, path } of edgeTargets(stage.to)) {
        if (target !== "end" && !siblings.has(target)) {
          edgeErrors = true;
          out.push(diag("OFS-5.3-edge-target", `Stage "${name}" targets "${target}", which is not a stage of this scope or end`, at(file, [...stagePath, "to", ...path])));
        }
      }
      const worker = isStr(stage.worker) ? stage.worker : undefined;
      const nested = "stages" in stage;
      if (nested) {
        const chain = scopeWorker === undefined ? ancestors : [...ancestors, scopeWorker];
        if (worker !== undefined && chain.includes(worker)) {
          out.push(diag("OFS-5.3-containment-cycle", `Nested scope "${name}" is staffed by "${worker}", which already drives an enclosing scope`, at(file, [...stagePath, "worker"])));
        } else if (worker !== undefined && worker === rootWorker) {
          out.push(diag("OFS-5.3-foreman-nested", `The foreman "${worker}" must not staff nested scope "${name}"`, at(file, [...stagePath, "worker"])));
        }
        checkScope(stage, stagePath, worker, chain, depth + 1);
      } else if (depth > 0 && worker !== undefined && worker === rootWorker) {
        out.push(diag("OFS-5.3-foreman-nested", `The foreman "${worker}" must not be staffed inside a nested scope (stage "${name}")`, at(file, [...stagePath, "worker"])));
      }
    }

    // Reachability of end, over valid sibling edges only, and only when every
    // edge in the scope resolved (otherwise the edge errors explain the problem).
    if (!edgeErrors && startTargets.length > 0) {
      const seen = new Set<string>();
      const queue = startTargets.map((t) => t.target);
      let reachesEnd = false;
      while (queue.length) {
        const name = queue.shift()!;
        if (seen.has(name)) continue;
        seen.add(name);
        const stage = stages[name];
        for (const { target } of edgeTargets(isObj(stage) ? stage.to : undefined)) {
          if (target === "end") reachesEnd = true;
          else queue.push(target);
        }
      }
      if (!reachesEnd) {
        const where = scopePath.length > 1 ? `scope "${String(scopePath[scopePath.length - 1])}"` : "the root scope";
        out.push(diag("OFS-5.3-end-unreachable", `end is not reachable from start in ${where}`, at(file, [...scopePath, "start"], true)));
      }
    }
  };
  checkScope(bp, ["blueprint"], rootWorker, [], 0);
  return out;
}
