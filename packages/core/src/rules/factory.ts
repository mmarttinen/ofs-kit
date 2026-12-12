import { diag, type Diagnostic } from "../diagnostics.js";
import type { ParsedFile } from "../source.js";
import { asArray, at, isObj, isStr, type RuleContext } from "./context.js";

/** §5.1: codeForge on repositories, and requiredRepos matching. */
export function factoryRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  const file = ctx.raw.factory;
  const data = ctx.factoryData;
  if (!file || !data) return out;

  const forges = asArray(data.codeForges).filter(isStr);
  const repos = asArray(data.repositories).filter(isObj);
  if (forges.length > 1) {
    asArray(data.repositories).forEach((r, i) => {
      if (isObj(r) && !("codeForge" in r)) {
        out.push(diag("OFS-5.1-repository-forge-required", `Repository ${String(r.owner)}/${String(r.name)} must declare codeForge because codeForges lists ${forges.length} forges`, at(file, ["repositories", i])));
      }
    });
  }

  const forgeOf = (r: Record<string, unknown>) => (isStr(r.codeForge) ? r.codeForge : forges.length === 1 ? forges[0] : undefined);
  const checkRequired = (f: ParsedFile) => {
    asArray(f.data?.requiredRepos).forEach((entry, i) => {
      if (!isObj(entry) || !isStr(entry.owner) || !isStr(entry.name)) return;
      const label = `${entry.owner}/${entry.name}`;
      const sameName = repos.filter((r) => r.owner === entry.owner && r.name === entry.name);
      if (isStr(entry.codeForge)) {
        const match = sameName.filter((r) => forgeOf(r) === undefined || forgeOf(r) === entry.codeForge);
        if (match.length === 0) out.push(diag("OFS-5.1-required-repo-unknown", `requiredRepos entry ${entry.codeForge}:${label} matches no repository in factory.yaml`, at(f, ["requiredRepos", i])));
      } else if (sameName.length === 0) {
        out.push(diag("OFS-5.1-required-repo-unknown", `requiredRepos entry ${label} matches no repository in factory.yaml`, at(f, ["requiredRepos", i])));
      } else if (new Set(sameName.map(forgeOf)).size > 1) {
        out.push(diag("OFS-5.1-required-repo-ambiguous", `requiredRepos entry ${label} exists on several forges; add codeForge`, at(f, ["requiredRepos", i])));
      }
    });
  };
  for (const f of ctx.raw.workers.values()) checkRequired(f);
  for (const f of ctx.raw.automations.values()) checkRequired(f);
  return out;
}
