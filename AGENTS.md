# AGENTS.md

Instructions for coding agents working on ofs-kit. This project is developed
almost entirely by agents, so keep this file accurate: when you change a
workflow, a convention or a command described here, update this file in the
same PR.

It is written for any agent, whatever the tool or model. What a later agent
needs to know belongs in this repository, an issue or a pull request, not in
your tool's private memory. `CLAUDE.md` only imports this file; don't add
instructions there.

## What ofs-kit is

A toolkit for the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec)
(OFS) v0.1: a validator, a compiler to native coding-agent configuration, and a
local runtime. It is general-purpose: it knows nothing about any particular
workflow, and no feature may exist only to serve one particular factory.

Out of scope for now: a hosted service or web UI, harnesses other than Claude
Code (no placeholder packages, no interface designed for an untried harness),
intake beyond GitHub, and runners other than Linux Docker.

Roadmap (each milestone ends with an npm release):

1. **M1 Validate:** loader, schemas, cross-file rules, `validate`, `init`. *In progress: `init` and the release are left (#5, #6, #7).*
2. **M2 Compile:** Claude Code agents and skills, fidelity report, GitHub Actions workflows. *In progress: the workflows and the warning for an unsupported harness are left (#15).*
3. **M3 Run:** Claude Agent SDK harness, Blueprint state machine, gates with resume, Docker runners, run records (#16).
4. **M4 Measure:** scorers and benchmark suites (#17).

## Picking up work

- The backlog is the repository's
  [GitHub issues](https://github.com/mmarttinen/ofs-kit/issues). Each one states
  its scope, and the larger ones say when they are done. #15 also lists what is
  left and what has been verified. Where an issue and `docs/brief.md` disagree,
  the issue is newer. Where an issue and this file disagree, ask.
- Merged pull requests hold the reasoning behind the code: what was decided, what
  the review found (from PR #4 on), and what was left open. Read the one that
  added the code you are changing (`git log --first-parent main`).
- Some issues need a decision from the maintainer and say so (#5 and #14, for
  example). Ask; don't decide for them. Publishing to npm, repository settings
  and merging are also theirs to do or approve.
- When you leave something for later, open an issue for it. A note in a pull
  request comment gets lost.
- When a PR finishes part of an issue, update the issue's status.

## Source of truth

- The spec is vendored at `vendor/open-factory-spec` (a git submodule pinned
  to a commit). **SPEC.md and `schemas/*.schema.json` there win over anything
  else**, including this file and the project brief.
- `docs/spec-notes.md` maps every normative rule to an error code, lists the
  rules we inferred, and records where SPEC.md and the schemas disagree. Read
  it before touching validation.
- Never invent OFS fields. ofs-kit-only settings go under the `x-ofs-kit`
  extension key.
- `docs/claude-code.md` is the current mapping from OFS to Claude Code.
- `docs/brief.md` is the original project brief: planned CLI commands and
  milestone done criteria. It is planning context, kept verbatim and not
  updated; this file, the issues and the spec win over it. What it says about
  `compile`'s output is superseded by `docs/claude-code.md`: the foreman is not a
  `CLAUDE.md` section, and nothing is written to `.mcp.json`. What it says about
  workflows, running and scoring is still only a plan.
- To move the spec pin: update the submodule, run `pnpm test`, and record any
  new rules or disagreements in `docs/spec-notes.md`.

## Commands

Needs Node.js 22.12 or later (CI uses 22) and the pnpm version in `package.json`.
`corepack enable` provides pnpm; Node 25 and later don't include corepack, so run
`npm install -g corepack` first.

```sh
git submodule update --init   # needed once; the build reads the vendored schemas
pnpm install
pnpm build                    # copies schemas into packages/core/schemas, then tsc -b
pnpm typecheck                # project build + tests (tsconfig.test.json)
pnpm test                     # vitest, all packages; build first (see below)
pnpm vitest run packages/core -t "<name>"      # some of the tests
node packages/cli/dist/bin.js validate <dir>   # try the CLI after a build
node packages/cli/dist/bin.js compile examples/issue-to-pr --out <repo>
```

Run `pnpm build`, `pnpm typecheck` and `pnpm test` before every commit. CI
runs the same three, in that order.

**Build before you test.** The CLI and harness tests import `@ofs-kit/core` and
`@ofs-kit/claude-code` from `dist/`. Without a build they fail to load; after an
edit without a rebuild they test the old code, and can pass when they should not.

There is no linter or formatter. Follow `.editorconfig` and the code around you.
One loader test is skipped when you run as root; CI runs it.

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
  access to real GitHub credentials:
  - This needs the `claude` CLI and model access, whichever agent you are. If you
    can't run it, say so in the PR.
  - Give the repository a local bare remote, and put a fake `gh` first on `PATH`
    that serves one issue and records what it is asked to post. None is checked in.
  - Use a disposable container or VM: the workers run commands.
  - Start it with `claude --agent foreman "Take issue #<n> through the blueprint."`
    and answer the `plan_approval` gate yourself.
  - Without a terminal, add `-p`, and a `--permission-mode` or `--allowedTools`
    that lets the workers edit files and run `git` and `gh`; otherwise Claude Code
    denies those calls. The run ends at the gate: answer it with
    `claude -p --resume <session-id> "approve"` and the same flags.
  - Nested scopes need workers that can start workers. Check that
    `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` is not set to 1, as some hosted
    environments do.
  - Report in the PR what ran, on which Claude Code version, and what the runs did
    not cover. PR #19 is an example.

## Adding or changing a validation rule

Tests enforce most of this, so a half-done `OFS-*` rule fails CI:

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

An `OFSKIT-*` code follows the same steps, with these differences. None exists
yet, and no test checks the first two points, so the first one should add that test.

- The severity is `warning`.
- `specRef` is the SPEC.md section the check relates to.
- The fixture is named `ofskit-<slug>`.
- If no `rules/<section>.ts` fits, put the check where the data is. For a missing
  file that is `loader.ts`, next to `OFS-2-missing-manifest`.
- Remove "None exist yet" from `docs/spec-notes.md`.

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
- GitHub enforces pull requests and merge commits on `main`, but does not require
  CI to pass (#12). Check CI yourself.
- PR descriptions have a summary, what is not included, and a test plan that
  shows what was actually run.
- Agents post from the maintainer's GitHub account. End each PR, issue and comment
  with a line naming the tool that wrote it.
- A change to a published package needs a changeset. `pnpm changeset` is
  interactive; you can write the file in `.changeset/` by hand instead, in the
  format of the ones there.
- Packages publish to npmjs under the `@ofs-kit` organization, which the
  maintainer owns, with `publishConfig.access: "public"` (the organization is on
  the free plan, which allows only public packages). Don't publish to GitHub
  Packages. The CLI is `@ofs-kit/cli` by choice; the unscoped name `ofs-kit` was
  unclaimed in January 2027, and there is no need to reserve it. Nothing is
  published yet (#7).

## Before asking for a merge

A human merges every PR. Ask only once all of these hold:

1. **Review.** If you have the `pr-review-toolkit:review-pr` skill (a Claude Code
   plugin), run it on the PR. Otherwise do the same review by hand, as described
   below. Fix every finding that holds up, in new commits on the PR branch. For
   a finding you don't fix, say why in the PR.
2. **Green CI on the final commit.** Wait for CI on the PR's head commit
   after the last push; earlier green runs don't count.
3. **Review summary in the PR.** Add a comment listing which reviews ran, what
   they found, what was fixed (with commit hashes) and what was left, and why.
   The comment on PR #4 is an example.
4. **Up to date.** The PR merges cleanly into the current `main`; if not,
   update the branch (see Git and releases) and repeat steps 2 and 3.

Then ask for the merge, stating the head commit that CI passed on, and wait. If
the maintainer tells you to do the merge, merge only that exact commit (the
GitHub merge API's `sha` parameter), so nothing unchecked lands.

**The review without the skill.** Give the diff against `main` to reviewers that
did not write it: subagents or new sessions with no knowledge of your reasoning,
or a separate pass of your own if you have neither. Cover each of these that
applies to the PR, and say in the summary which ones you skipped:

- **Code:** bugs, and breaches of this file or the spec.
- **Tests:** behaviour that could break without a test failing. Break the code on
  purpose and see whether a test notices.
- **Errors:** failures that are swallowed, misreported or blamed on the wrong thing.
- **Types:** new types that allow states that cannot happen.
- **Comments and docs:** claims that the code does not bear out.

Reproduce a finding before you fix it; reviewers are sometimes wrong. The checklist
applies to documentation-only PRs too, until #13 is settled.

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
- `ofs-kit run` (M3) will execute commands without asking: it must run workers
  only inside Docker runners. Until then, the manual test runs above go in a
  disposable container or VM.
