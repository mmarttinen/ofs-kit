# AGENTS.md

Instructions for coding agents working on ofs-kit. This project is developed
almost entirely by agents, so keep this file accurate: when you change a
workflow, a convention or a command described here, update this file in the
same PR.

## What ofs-kit is

A toolkit for the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec)
(OFS) v0.1: a validator, a compiler to native coding-agent configuration, and a
local runtime. It is general-purpose: it knows nothing about any particular
workflow, and no feature may exist only to serve one particular factory.

Out of scope for now: a hosted service or web UI, harnesses other than Claude
Code (no placeholder packages, no interface designed for an untried harness),
intake beyond GitHub, and runners other than Linux Docker.

Roadmap (each milestone ends with an npm release):

1. **M1 Validate:** loader, schemas, cross-file rules, `validate`, `init`. *In progress.*
2. **M2 Compile:** Claude Code agents and skills, fidelity report, GitHub Actions workflows. *In progress: all but the workflows.*
3. **M3 Run:** Claude Agent SDK harness, Blueprint state machine, gates with resume, Docker runners, run records.
4. **M4 Measure:** scorers and benchmark suites.

## Source of truth

- The spec is vendored at `vendor/open-factory-spec` (a git submodule pinned
  to a commit). **SPEC.md and `schemas/*.schema.json` there win over anything
  else**, including this file and the project brief.
- `docs/spec-notes.md` maps every normative rule to an error code, lists the
  rules we inferred, and records where SPEC.md and the schemas disagree. Read
  it before touching validation.
- Never invent OFS fields. ofs-kit-only settings go under the `x-ofs-kit`
  extension key.
- `docs/brief.md` is the original project brief: the Claude Code mapping
  table, CLI commands and milestone done criteria. It is planning context,
  kept verbatim and not updated; this file and the spec win over it.
- To move the spec pin: update the submodule, run `pnpm test`, and record any
  new rules or disagreements in `docs/spec-notes.md`.

## Commands

```sh
git submodule update --init   # needed once; the build reads the vendored schemas
pnpm install
pnpm build                    # copies schemas into packages/core/schemas, then tsc -b
pnpm typecheck                # project build + tests (tsconfig.test.json)
pnpm test                     # vitest, all packages
node packages/cli/dist/bin.js validate <dir>   # try the CLI after a build
node packages/cli/dist/bin.js compile examples/issue-to-pr --out <repo>
```

Run `pnpm build`, `pnpm typecheck` and `pnpm test` before every commit. CI
runs the same three.

## Layout

| Path | Contents |
| --- | --- |
| `packages/core` (`@ofs-kit/core`) | Harness-agnostic: loader, schema validation, cross-file rules, the resolved model; later the `Harness` interface, Blueprint engine, run records, scorers |
| `packages/cli` (`@ofs-kit/cli`, command `ofs-kit`) | commander CLI. `compile` always uses `@ofs-kit/claude-code`; choosing by `harness.type` waits for a second harness |
| `packages/harness-claude-code` (`@ofs-kit/claude-code`) | Compiles the resolved model to `.claude/` files, in memory; the CLI writes them. The only package that may depend on `@anthropic-ai/claude-agent-sdk` (M3) |
| `examples/` | Example factories, plain OFS (nothing ofs-kit-specific outside `x-ofs-kit`). A test keeps each one valid with no diagnostics; they are also the end-to-end targets for compile and run |
| `vendor/open-factory-spec` | The spec submodule. Never edit it |
| `docs/spec-notes.md` | Rule → error code reference |
| `docs/claude-code.md` | How OFS maps to Claude Code, and why |
| `docs/brief.md` | Original project brief (historical, not updated) |

Package boundary: **core must never import another `@ofs-kit` package**; a
test enforces it. Design the `Harness` interface from what Claude Code
actually needs; revise it when a second harness arrives, not before.

Inside core, validation flows: `loader.ts` (walk the tree, parse files,
keep positions) → `schema.ts` (ajv against the vendored schemas) →
`rules/*.ts` (cross-file checks, one module per SPEC.md section) →
`validate.ts` (orchestrates, sorts diagnostics) → `resolve.ts` (only for a
valid factory: SPEC.md §4 inheritance, producing the types in `model.ts`,
returned as `validateFactory().resolved`). Resolver decisions are listed
in `docs/spec-notes.md` §4; fixtures with a `resolved.json` pin them.

## Diagnostics

- Every problem in a factory is a `Diagnostic` returned to the caller; never
  throw for one. Throw only for programmer errors or an unreadable root.
- When a file fails to parse, rules that depend on it stay quiet rather than
  report what they cannot know (for example, no "factory.yaml has no
  blueprint" when factory.yaml is broken). Add a fixture for each such case.
- Codes live in `CODES` in `packages/core/src/diagnostics.ts`:
  - `OFS-<section>-<slug>` enforces SPEC.md section `<section>`; its
    `specRef` must be `SPEC.md §<section>`.
  - `OFS-SCHEMA` is the fallback for schema violations without a specific code.
  - `OFSKIT-<slug>` is for ofs-kit's own checks. These must never be errors:
    a factory valid under the spec must stay valid under ofs-kit.
- Diagnostics point at the exact YAML node (`locate()` in `source.ts`) and
  carry a JSON Pointer.
- Every lossy mapping (compile, run) must be reported, never silent.

## Changing what compile produces

- Read `docs/claude-code.md` first, and update it with the change. Check formats
  against the current Claude Code docs, not from memory.
- `packages/harness-claude-code/test/golden/` holds the exact output for each case.
  After an intended change, run `pnpm vitest run packages/harness-claude-code -u`
  and review the diff like code: it is the prompt text agents will get.
- Golden files store `.claude` as `dot-claude`. Never commit compiled output under
  a real `.claude/` here: Claude Code would load it when working in this repository.
- The tests do not run Claude Code. When a change affects how agents behave, also
  compile `examples/issue-to-pr` into a throwaway repository and run it, with no
  access to real GitHub credentials.

## Adding or changing a validation rule

Tests enforce each step, so a half-done rule fails CI:

1. Add the code to `CODES` with severity, `specRef` and a one-line summary.
2. Implement it: a schema-error mapping in `codeFor()` in `schema.ts`, or a
   check in the matching `rules/<section>.ts`. Rules must tolerate files that
   failed to parse or validate (use the guards in `rules/context.ts`).
3. Add a fixture directory `packages/core/test/fixtures/<section>-<slug>/`:
   the smallest factory that breaks only this rule, plus `expect.json`
   listing the exact `code`, `file` and `line` of every diagnostic, warnings
   included. A valid fixture has `[]`. Only if no fixture can trigger the
   code (git stores no permissions, for example), cover it with a unit test
   and list it in `UNIT_TESTED` in `test/coverage.test.ts`.
4. Document the rule in `docs/spec-notes.md`, marking it as an interpretation
   if SPEC.md implies rather than states it.

Fixtures are plain files, edited by hand. Each case is a complete small
factory (`factory.yaml` plus a foreman worker at minimum). If a fixture's
exact bytes matter (CRLF, invalid UTF-8), add it to `.gitattributes` with
`-text`, or git will normalize it.

## Code conventions

- TypeScript strict with `exactOptionalPropertyTypes` and
  `noUncheckedIndexedAccess`; ESM only. Relative imports end in `.js`.
- Dependencies: `yaml` (YAML 1.2, duplicate keys rejected), `ajv` (2020-12),
  `commander`, `vitest`. Ask before adding another runtime dependency.
- ajv runs with `inlineRefs: false` so every `$defs` entry compiles on its own.
  `errorOrigin()` relies on this to name which definition an error came from;
  don't change one without the other.
- Every CLI command supports `--json`.

## Git and releases

- Conventional commits (`feat(core): ...`, `fix(cli): ...`, `docs: ...`).
- Small PRs, each with tests for what it changes.
- Merge PRs into `main` with a merge commit, not "Squash and merge" or
  "Rebase and merge": the individual commits are the audit trail of agent
  work. Before merging, keeping your own PR branch current is fine: rebase it
  onto `main` and push with `--force-with-lease`, or merge `main` into it.
  Never rewrite someone else's branch or anything already on `main`.
  `git log --first-parent main` shows one line per merged PR.
- A change to a published package needs a changeset (`pnpm changeset`).
- Packages publish to npmjs under the `@ofs-kit` organization, with
  `publishConfig.access: "public"` (the organization is on the free plan).
  Don't publish to GitHub Packages.

## Before asking for a merge

A human merges every PR. Ask only once all of these hold:

1. **Review.** Run the `review-pr` skill (`pr-review-toolkit:review-pr` in
   Claude Code) on the PR. Fix every finding that holds up, in new commits
   on the PR branch. For a finding you don't fix, say why in the PR.
2. **Green CI on the final commit.** Wait for CI on the PR's head commit
   after the last push; earlier green runs don't count.
3. **Review summary in the PR.** Add a comment listing what the review found,
   what was fixed (with commit hashes) and what was left, and why.
4. **Up to date.** The PR merges cleanly into the current `main`; if not,
   update the branch (see Git and releases) and repeat steps 2 and 3.

Then ask for the merge, stating the head commit that CI passed on. Merge only
that exact commit (the GitHub merge API's `sha` parameter), so nothing
unchecked lands.

## Branding and licensing

- Describe ofs-kit as "a toolkit for the Open Factory Spec" or
  "OFS-compatible". Never use Warp's name or logo for the project, and never
  imply that Warp made or endorses it.
- Name harness packages after the harness (`@ofs-kit/claude-code`); don't use
  "Claude" as a brand of the project.
- ofs-kit is MIT. Keep the spec's MIT notice with the vendored spec and the
  schemas copied into core.

## Known pitfalls

- Warp's `warp-factory-examples` use the older `v1alpha1` format and fail OFS
  0.1 validation. Don't loosen the validator to make them pass; see
  `docs/spec-notes.md`.
- Blueprint transitions are natural language decided by the foreman model:
  log every transition decision in run records (M3).
- Headless runs execute commands without asking: run workers only inside
  Docker runners (M3).
