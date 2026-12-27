# Spec notes: OFS v0.1 rules and ofs-kit error codes

Pinned spec: [`vendor/open-factory-spec`](../vendor/open-factory-spec) at commit
`a2e08ab` (SPEC.md v0.1 and the 9 JSON Schemas in `schemas/`). When this file
and SPEC.md disagree, SPEC.md wins.

## How codes are named

- `OFS-<section>-<slug>`: enforces a rule of SPEC.md section `<section>`.
  Every such code's `specRef` is `SPEC.md §<section>`; a test checks this.
- `OFS-SCHEMA`: a JSON Schema violation that no more specific code describes
  (type, enum, pattern, minimum, required key...). Its `specRef` names the schema file.
- `OFSKIT-*`: reserved for ofs-kit's own diagnostics. They will never be errors,
  so a factory valid under the spec stays valid under ofs-kit. None exist yet.

A YAML document whose aliases expand past 100 nodes is reported as
`OFS-3-yaml-syntax` rather than expanded, to guard against alias bombs.

Each diagnostic has `code`, `severity`, `message`, `file` (relative to the
factory root), `line` and `column` when known, `pointer` (a JSON Pointer into the
file's YAML), and `specRef`. Every code below has a fixture in
[`packages/core/test/fixtures/`](../packages/core/test/fixtures) whose
`expect.json` asserts the exact code, file and line; a test fails if a code
has no fixture (or, for the few codes no fixture can trigger, a named unit test)
or is missing from this file. Rules also stay quiet about a file that failed to
parse: a broken `factory.yaml` does not produce "no blueprint" errors elsewhere.

**Check** says where a rule is enforced:

- *loader*: while reading files.
- *schema*: by the vendored JSON Schema; ofs-kit only maps the error to a code.
- *rule*: a cross-file check in `packages/core/src/rules/`.

**Interpretation** marks a rule SPEC.md implies but does not state in so many
words. Those are listed again under [Interpretations](#interpretations).

## §1 Versioning and extensibility

| Rule | Check | Code |
| --- | --- | --- |
| `factory.yaml` MUST declare `schemaVersion: "0.1"` | schema | `OFS-1-schema-version` |
| Core objects reject unknown keys except `x-` extension keys | schema | `OFS-1-unknown-key` |

ofs-kit's own settings will live under `x-ofs-kit`, which the schemas already accept.

## §2 Directory layout and identity

| Rule | Check | Code |
| --- | --- | --- |
| Exactly one `factory.yaml`, at the root | loader | `OFS-2-missing-factory` |
| Symlinks SHOULD NOT be followed | loader | `OFS-2-symlink` (warning) |
| Every file and directory in the tree can be read | loader | `OFS-2-unreadable` |
| `workers/<name>/`, `automations/<name>/`, `scorers/<slug>/` and `benchmarks/<suite>/` hold their manifest | loader | `OFS-2-missing-manifest` (warning) |
| Workers, automations, runners and webhooks take identity from the path | loader | none: the loader keys resources by path |

`OFS-2-symlink` is a warning, not an error: the spec says not to follow
symlinks, not to reject trees containing them. A symlinked file is invisible to
every other check (for example, a stage prompt file that is a symlink is reported
missing by `OFS-5.3-prompt-file-missing`).

`OFS-2-unreadable` is an error because ofs-kit cannot vouch for a tree it
could not read. Only an unreadable factory root is not a diagnostic: the
command fails with exit code 2. Git does not store permissions, so a unit
test covers this code instead of a fixture.

`OFS-2-missing-manifest` is a warning because SPEC.md does not say such a
directory is an error; it is simply not a resource.

## §3 File formats

| Rule | Check | Code |
| --- | --- | --- |
| Files are UTF-8 | loader | `OFS-3-encoding` |
| YAML must parse | loader | `OFS-3-yaml-syntax` |
| Duplicate mapping keys MUST be rejected | loader | `OFS-3-duplicate-key` |
| Each YAML file (and frontmatter) is a single mapping | loader | `OFS-3-not-mapping` |
| Markdown files MUST begin with `---` and contain a closing `---` | loader | `OFS-3-frontmatter-fence` |
| Empty frontmatter is `{}` | loader | none: accepted |
| Normalize CRLF and CR to LF | loader | none: always applied |

YAML is parsed as YAML 1.2 (core schema): `<<` merge keys are ordinary keys.

## §4 Inheritance and override semantics

| Rule | Check | Code |
| --- | --- | --- |
| `model` and `harness` are mutually exclusive; `workerDefaults` declares exactly one | schema | `OFS-4-model-xor-harness` |
| Omitted fields inherit; `null` inherits or clears per field; lists and maps replace; `requiredRepos` adds | resolver | none: applied by the resolved model |
| A worker sees `workers/<name>/skills/**` and `skills/**`; worker skills win on name collision | resolver | none |

*resolver* is `packages/core/src/resolve.ts`. It runs only on a factory that
validated without errors and returns the result as `validateFactory().resolved`
(types in `model.ts`). It applies the chain `workerDefaults` → worker →
automation as follows; fixtures with a `resolved.json`
(`packages/core/test/fixtures/resolve-*`) pin each case.

| Field | Omitted | `null` | Value |
| --- | --- | --- | --- |
| `model` | inherit | inherit | selects the runtime's default harness with that model; drops the inherited harness's `type`, `reasoningLevel`, `auth` and `x-` keys (interpretation) |
| `harness` | inherit | n/a (schema) | sparse override, field by field below |
| `harness.type` | inherit | inherit | replaces |
| `harness.model` | inherit | inherit (disagreement 3) | replaces; `""` defers to the harness environment's default |
| `harness.reasoningLevel` | inherit | clears | replaces; `""` clears, as `clearableString` says |
| `harness.auth` | inherit | clears | replaces whole |
| `harness` `x-*` keys | inherit, key by key | sets the key to `null` | replace key by key (interpretation) |
| `runner` | inherit | inherit | replaces |
| `secrets`, `mcpServers` | inherit | n/a (schema) | replace whole; `[]` / `{}` clear |
| `networkPolicy` | inherit | inherit | replaces whole; the chain starts at the top-level `networkPolicy` (disagreement 2) |
| `requiredRepos` | none (worker) / the worker's (automation) | n/a | an automation's are added to its worker's, without duplicates |

Other resolved values:

- With nothing declared at any level, `runner` and `networkPolicy` are
  absent (the runtime picks a runner; egress is allowed), and `secrets` and
  `mcpServers` are empty.
- `workerRole` omitted or `null` is `custom`.
- `spawnableBy` omitted is the foreman alone. With a blueprint it is
  `"blueprint"`, since the graph decides.
- An automation with neither `worker` nor `stage` targets the foreman. One
  that targets a stage runs with the stage worker's settings, as it may
  declare no overrides of its own.
- `enabled` defaults to `true`. A repository's `deferred` defaults to `false`,
  and its `codeForge` to the only `codeForges` entry.
- `requiredRepos` entries resolve to the factory repository they match:
  with `codeForge`, the repository on that forge, else one whose forge is
  unknown. An entry is a reference, so its own `x-*` keys are not carried
  into the resolved model; the repository's are. (Interpretation.)
- A skill is a directory holding `SKILL.md`, named by its path below
  `skills/` (`style`, or `group/style` when nested). SPEC.md does not say
  what a skill's name is; the path is unique within each `skills/` tree, so
  collisions happen only between the worker's and the factory's.
  (Interpretation.)
- `x-*` keys of factory.yaml, `workerDefaults`, workers, automations and
  repositories are kept in `extensions` and not inherited (SPEC.md gives
  them no semantics); only a harness's `x-*` keys inherit, as fields of a
  sparse override.
- The top-level `secrets` and `mcpServers` stay on the resolved factory but
  do not feed the chain, which starts at `workerDefaults` as SPEC.md §4
  says. Only `networkPolicy`, which `workerDefaults` cannot declare, starts
  at the top level. (Interpretation.)
- Not resolved yet: the scorer chain (`scorerDefaults` → scorer), runners,
  webhooks and benchmarks. The resolved factory carries the blueprint as
  declared.

## §5.1 Factory

| Rule | Check | Code |
| --- | --- | --- |
| With more than one `codeForges` entry, every repository declares `codeForge` | rule | `OFS-5.1-repository-forge-required` |
| Every `requiredRepos` entry matches a factory repository | rule | `OFS-5.1-required-repo-unknown` |
| …and declares `codeForge` if the same owner/name exists on several forges | rule | `OFS-5.1-required-repo-ambiguous` |
| `secrets` lists names only; values never appear in files | not checkable | none |

A repository's forge is its `codeForge`, or the only `codeForges` entry when
there is exactly one. A `requiredRepos` entry with `codeForge` also matches a
repository whose forge is unknown.

## §5.2 Workers

| Rule | Check | Code |
| --- | --- | --- |
| At least one worker | rule | `OFS-5.2-no-workers` |
| Exactly one worker declares `workerRole: foreman` | rule | `OFS-5.2-foreman-count` |
| Every `spawnableBy` name exists in `workers/` | rule | `OFS-5.2-spawnable-by-unknown` |
| `spawnableBy` MUST NOT be declared when a blueprint exists | rule | `OFS-5.2-spawnable-by-with-blueprint` |
| A `runner` names an existing `runners/<runner>.yaml` | rule | `OFS-5.2-runner-missing` |

`OFS-5.2-runner-missing` is checked for every runner reference, not only on
workers: `workerDefaults.runner`, `scorerDefaults.runner`, automations,
scorers and a suite's `correctnessScorer.runner`. SPEC.md states the rule for
workers; the schemas describe every `runnerRef` as "a runner declared under
`runners/<name>.yaml`". (Interpretation.)

The "no foreman" error is skipped while some worker file failed to parse,
since that file may be the foreman.

## §5.3 Blueprint

| Rule | Check | Code |
| --- | --- | --- |
| `blueprint.worker` MUST name the foreman | rule | `OFS-5.3-root-worker-not-foreman` |
| Stage names are non-empty, contain no `/`, and are not `start`, `end` or `foreman` | schema | `OFS-5.3-stage-name-invalid` |
| Stage names are unique across the whole blueprint, nested scopes included | rule | `OFS-5.3-stage-name-duplicate` |
| A stage is a leaf (`prompt`) or a nested scope (`start` + `stages`) | schema | `OFS-5.3-stage-kind` |
| A stage's `worker` exists in `workers/` | rule | `OFS-5.3-stage-worker-unknown` (interpretation) |
| `prompt: { file }` points to an existing file inside the factory root | rule | `OFS-5.3-prompt-file-missing` |
| Worker containment is acyclic | rule | `OFS-5.3-containment-cycle` |
| The foreman is not staffed inside a nested scope | rule | `OFS-5.3-foreman-nested` |
| `start.to` targets sibling stages, never `end` | rule | `OFS-5.3-start-target` |
| Stage `to` targets sibling stages or `end` | rule | `OFS-5.3-edge-target` |
| `end` is reachable from `start` in every scope | rule | `OFS-5.3-end-unreachable` |
| Gates and gate answers in `when` | not checkable | none: `when` is natural language |

Containment: a nested scope may not be staffed by the worker of any enclosing
scope (including the root scope's foreman). A leaf stage whose worker is an
ancestor scope's worker is allowed: it is a child run, not a scope. Because
the root scope is staffed by the foreman, a nested scope staffed by the
foreman is reported as a containment cycle; a nested leaf staffed by the
foreman is reported as `OFS-5.3-foreman-nested`.

Reachability is checked only in scopes where every edge resolved, so one
broken edge is not also reported as an unreachable `end`. Disconnected stages
are allowed, as SPEC.md says.

## §5.4 Automations

| Rule | Check | Code |
| --- | --- | --- |
| At least one trigger | schema | `OFS-SCHEMA` |
| A stage-targeted automation declares no `worker` and no per-run overrides | schema | `OFS-5.4-stage-overrides` |
| Targeting a stage requires a blueprint | rule | `OFS-5.4-stage-without-blueprint` |
| …and an existing stage | rule | `OFS-5.4-stage-unknown` |
| A targeted `worker` exists | rule | `OFS-5.4-worker-unknown` (interpretation) |
| `schedule`/`cron_fired` triggers declare `schedule.cron`; others declare no `schedule` | schema | `OFS-5.4-schedule` |
| At most one inline schedule per automation omits `schedule.name` | rule | `OFS-5.4-unnamed-schedules` |
| Trigger filters, provider and event names are runtime-defined | not checkable | none |

`schedule.name: null` counts as omitted, as for any optional field.

## §5.5 Runners

| Rule | Check | Code |
| --- | --- | --- |
| Linux runners (the default OS) declare `platform.linux.dockerImage` and no `platform.mac`; macOS runners no `platform.linux`; Windows runners neither | schema | `OFS-5.5-platform` |

ofs-kit will only *run* Linux runners. That is a limit of `ofs-kit run`, not of the
spec, so `validate` accepts macOS and Windows runners.

## §5.6 Webhooks

| Rule | Check | Code |
| --- | --- | --- |
| `secretName` is required | schema | `OFS-SCHEMA` |
| `signatureScheme` is required with `authMode: signature` and forbidden otherwise | schema | `OFS-5.6-signature-scheme` |
| `deliveryIdHeader` is a valid HTTP header name | rule | `OFS-5.6-delivery-id-header` |
| …and not a credential-bearing header | rule | `OFS-5.6-delivery-id-credential` |

Valid header names are RFC 9110 tokens. Credential-bearing headers are
`Authorization` and `Cookie` (SPEC.md's examples) plus `Proxy-Authorization`,
`Set-Cookie`, `X-Api-Key` and `X-Auth-Token`, compared case-insensitively.
(Interpretation: the list beyond the two examples is ofs-kit's.)

## §5.7 Scorers

| Rule | Check | Code |
| --- | --- | --- |
| The body (rubric) is non-empty | rule | `OFS-5.7-rubric-empty` |
| Exactly one of `workers`, `stages` or `scopeMode: task` | schema | `OFS-5.7-target` |
| `workers` exist | rule | `OFS-5.7-worker-unknown` |
| `stages` require a blueprint | rule | `OFS-5.7-stage-without-blueprint` |
| …and exist | rule | `OFS-5.7-stage-unknown` |
| `name` is unique across scorers | rule | `OFS-5.7-name-duplicate` |
| At least 2 labels | schema | `OFS-SCHEMA` |
| Label `value`s are unique | rule | `OFS-5.7-label-duplicate` |
| At least one label scores `>= passingScore` and one `< passingScore` | rule | `OFS-5.7-labels-span` |
| `samplingRate` is in [0, 100] | schema | `OFS-SCHEMA` |

A body of only whitespace counts as empty.

## §5.8 Benchmarks

| Rule | Check | Code |
| --- | --- | --- |
| Exactly one of `worker`, `stage` or `scopeMode: task` | schema | `OFS-5.8-target` |
| Suite `name` is unique | rule | `OFS-5.8-name-duplicate` |
| A suite's `worker` exists | rule | `OFS-5.8-worker-unknown` (interpretation) |
| `stage` requires a blueprint | rule | `OFS-5.8-stage-without-blueprint` |
| …and an existing stage | rule | `OFS-5.8-stage-unknown` (interpretation) |
| Every listed task has `tasks/<slug>.yaml` | rule | `OFS-5.8-task-file-missing` |
| Every task file is listed exactly once | rule + schema | `OFS-5.8-task-unlisted` |
| Configuration names are unique within a suite | rule | `OFS-5.8-configuration-duplicate` |
| Configuration workers exist | rule | `OFS-5.8-configuration-worker-unknown` |
| `startingRepoRefs` pin full 40-character commit SHAs | schema | `OFS-5.8-commit-sha` |

`OFS-5.8-task-unlisted` covers both a task file missing from `tasks` (rule) and
a slug listed twice (the schema's `uniqueItems`). A suite that omits `tasks`
lists no tasks, so any task file is unlisted.

## Schema violations

| Rule | Check | Code |
| --- | --- | --- |
| Any other type, enum, pattern, range or required-key violation | schema | `OFS-SCHEMA` |

## Interpretations

Rules SPEC.md implies without stating outright. Items 1 to 4 are errors
today; items 5 to 8 are resolver decisions. Revisit if upstream clarifies.

1. Stage, automation and benchmark-suite `worker` references must exist in
   `workers/`. SPEC.md states existence only for `spawnableBy`, scorers and
   configurations.
2. A benchmark suite's `stage` must exist. SPEC.md says only that it
   "requires a blueprint"; for automations and scorers it says "existing".
3. Every runner reference must exist, not only a worker's.
4. The credential-header list beyond `Authorization` and `Cookie`.
5. `model: <id>` on a worker or automation replaces an inherited explicit
   harness whole, rather than only its model: SPEC.md calls it shorthand
   for the runtime's default harness.
6. `x-*` keys inside `harness` inherit key by key; elsewhere they are not
   inherited.
7. A skill's name is its directory path below `skills/`.
   `requiredRepos` entries resolve to factory repositories, preferring an
   exact `codeForge` match; their own `x-*` keys are not carried.
8. The top-level `secrets` and `mcpServers` are not the parents of
   `workerDefaults`; the top-level `networkPolicy` is.

## Where SPEC.md and the schemas disagree

1. **`harness.type: null` alone is rejected.** SPEC.md §4 says `null` on
   `harness.type` inherits. But `harnessOverride` requires at least one of a
   *string* `type`, a *string* `model`, `reasoningLevel` or `auth`, so
   `harness: { type: null }` fails the schema. `harness: { type: null, model: x }`
   passes. ofs-kit follows the schema.
2. **`networkPolicy` is missing from `workerDefaults` and automations.**
   SPEC.md §4 lists `networkPolicy` among the nullable overrides of the chain
   `workerDefaults` → `worker.md` → `automation.md`. The schemas allow it at
   the top of `factory.yaml` and in `worker.md`, but not in `workerDefaults`
   or `automation.md`, where it is rejected as an unknown key. ofs-kit follows the
   schema. The resolved model treats the top-level `networkPolicy` as the
   default, which a worker may override and its automations inherit.
3. **`harness.model` can be `null` or empty.** The schemas make `harness.model`
   clearable (`string | null`) on overrides and allow `""` in
   `workerDefaults.harness.model`. SPEC.md lists only `harness.reasoningLevel`
   and `harness.auth` as clearable and says nothing of `harness.model: null`.
   The resolved model follows the schema's own description of
   `harness.model`: `null` inherits and `""` defers to the harness
   environment's default. The gap is only that SPEC.md says neither.
4. **Extra worker roles.** The `workerRole` enum includes `triage`, `spec`,
   `implement`, `review` and `verify`. SPEC.md mentions only `foreman` and the
   default `custom`. Not a conflict, but the extra roles have no specified meaning.
5. **Benchmark configurations cannot set `reasoningLevel`.** A configuration's
   `harness` requires `type` and `model` and has no `reasoningLevel`, while
   SPEC.md §5.8 says configurations override "`model` or `harness`".
6. **No `$id` in the schemas.** They reference each other by file name
   (`common.schema.json#/$defs/...`), so tools must register each schema under
   its file name. Not a disagreement, but worth an upstream `$id`.

## Outside the spec, but affecting ofs-kit

- **Warp's example factories are not OFS 0.1.** All 22 factories in
  `warpdotdev/warp-factory-examples` (at `3d3bc5d`) declare
  `schemaVersion: v1alpha1`, use uppercase roles (`workerRole: FOREMAN`), use
  keys absent from the 0.1 schemas (`alias`, `credentialStrategy`, `github`),
  and use auth sources the schema does not allow (`managedSecret`). Every one
  fails `ofs-kit validate`. The repository validates them against Warp's
  hosted parser, not against the published schemas.
- **`schedule.cron` accepts `@every <duration>` and `@hourly`-style
  descriptors.** GitHub Actions' `schedule` accepts only five-field cron, so
  `ofs-kit compile` will have to report those as lossy (M2).
