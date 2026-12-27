import { diag, type Diagnostic } from "../diagnostics.js";
import { matchRequiredRepo } from "../repos.js";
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

  const checkRequired = (f: ParsedFile) => {
    asArray(f.data?.requiredRepos).forEach((entry, i) => {
      if (!isObj(entry) || !isStr(entry.owner) || !isStr(entry.name)) return;
      const ref = { owner: entry.owner, name: entry.name, ...(isStr(entry.codeForge) ? { codeForge: entry.codeForge } : {}) };
      const label = `${ref.codeForge ? `${ref.codeForge}:` : ""}${ref.owner}/${ref.name}`;
      const match = matchRequiredRepo(ref, repos, forges);
      if (match.kind === "unknown") out.push(diag("OFS-5.1-required-repo-unknown", `requiredRepos entry ${label} matches no repository in factory.yaml`, at(f, ["requiredRepos", i])));
      else if (match.kind === "ambiguous") out.push(diag("OFS-5.1-required-repo-ambiguous", `requiredRepos entry ${label} exists on several forges; add codeForge`, at(f, ["requiredRepos", i])));
    });
  };
  for (const f of ctx.raw.workers.values()) checkRequired(f);
  for (const f of ctx.raw.automations.values()) checkRequired(f);
  return out;
}
