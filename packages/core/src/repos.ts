/** Repository matching shared by the §5.1 rules and the resolver. */

export interface RepoRef {
  owner: string;
  name: string;
  codeForge?: string;
}

/** A repository's forge: its own `codeForge`, or the only `codeForges` entry. */
export function forgeOf(repo: { codeForge?: unknown }, forges: readonly string[]): string | undefined {
  return typeof repo.codeForge === "string" ? repo.codeForge : forges.length === 1 ? forges[0] : undefined;
}

export type RepoMatch<R> = { kind: "match"; repo: R } | { kind: "unknown" } | { kind: "ambiguous" };

/**
 * Finds the factory repository a `requiredRepos` entry names. An entry with
 * `codeForge` matches a repository on that forge or, failing that, one whose
 * forge is unknown; one without
 * `codeForge` is ambiguous when the owner/name exists on several forges.
 */
export function matchRequiredRepo<R extends { owner?: unknown; name?: unknown; codeForge?: unknown }>(
  entry: RepoRef,
  repos: readonly R[],
  forges: readonly string[],
): RepoMatch<R> {
  const sameName = repos.filter((r) => r.owner === entry.owner && r.name === entry.name);
  if (entry.codeForge !== undefined) {
    // An exact forge match wins over a repository whose forge is unknown.
    const repo =
      sameName.find((r) => forgeOf(r, forges) === entry.codeForge) ?? sameName.find((r) => forgeOf(r, forges) === undefined);
    return repo ? { kind: "match", repo } : { kind: "unknown" };
  }
  const repo = sameName[0];
  if (!repo) return { kind: "unknown" };
  if (new Set(sameName.map((r) => forgeOf(r, forges))).size > 1) return { kind: "ambiguous" };
  return { kind: "match", repo };
}
