import { diag, type Diagnostic } from "../diagnostics.js";
import { asArray, at, isObj, isStr, type RuleContext } from "./context.js";

/** §5.4: automation targets and inline schedule names. */
export function automationRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const f of ctx.raw.automations.values()) {
    const d = f.data;
    if (!d) continue;
    if (isStr(d.stage)) {
      if (!ctx.blueprint && ctx.factoryData) out.push(diag("OFS-5.4-stage-without-blueprint", `Automation targets stage "${d.stage}" but factory.yaml has no blueprint`, at(f, ["stage"])));
      else if (ctx.blueprint && !ctx.stageNames.has(d.stage)) out.push(diag("OFS-5.4-stage-unknown", `Stage "${d.stage}" does not exist in the blueprint`, at(f, ["stage"])));
    }
    if (isStr(d.worker) && !ctx.workerNames.has(d.worker)) {
      out.push(diag("OFS-5.4-worker-unknown", `Worker "${d.worker}" has no workers/${d.worker}/worker.md`, at(f, ["worker"])));
    }
    let unnamed = 0;
    asArray(d.triggers).forEach((t, i) => {
      if (!isObj(t) || !isObj(t.schedule)) return;
      if (t.schedule.name === undefined || t.schedule.name === null) {
        unnamed++;
        if (unnamed > 1) out.push(diag("OFS-5.4-unnamed-schedules", "Only one inline schedule per automation may omit schedule.name", at(f, ["triggers", i, "schedule"])));
      }
    });
  }
  return out;
}
