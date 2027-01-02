> **About this document.** This is the original project brief, written on
> 2026-12-12 to start the repository, and kept verbatim as planning context.
> It is not kept up to date. Where it disagrees with the vendored SPEC.md or
> schemas, those win; for current conventions and status, see
> [`AGENTS.md`](../AGENTS.md) and [`spec-notes.md`](spec-notes.md).
> Decisions made since: the CLI publishes as `@ofs-kit/cli` (command
> `ofs-kit`); what this brief says about the output of `compile`, in the
> mapping table and elsewhere, is superseded by
> [`claude-code.md`](claude-code.md); and M1's "every Warp example factory
> passes" criterion is under review because those examples use the older
> `v1alpha1` format.

# ofs-kit: project brief

Brief for a Claude Code session starting a new repository. Written 2026-12-12.

## Mission and scope

ofs-kit is an open-source (MIT) toolkit for the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) (OFS): a validator, a compiler and a local runtime, organized as a monorepo with one package per coding-agent harness. The first and only harness for now is Claude Code. Today the only OFS runtime is Warp Factories, a hosted product. ofs-kit lets anyone run the same factory definition on their own machine or in CI, with their own subscription or API key.

ofs-kit is general-purpose tooling: it knows nothing about any particular workflow. Each workflow, such as an AI-native SDLC pipeline, is just one factory defined in OFS and run by ofs-kit.

**Goals**

- Read and validate any OFS v0.1 factory directory, raising the same errors a conformant runtime must raise.
- Compile a factory into native Claude Code configuration that a developer can use interactively.
- Run a factory headlessly: the foreman, its workers, the Blueprint stages and human gates.
- Trigger runs from cron and GitHub events through GitHub Actions.
- Score runs and execute benchmarks so factory changes can be measured.

**Non-goals for now**

- A hosted service, web UI or multi-tenant control plane.
- Harnesses other than Claude Code. The monorepo has room for them, but no placeholder packages and no interface designed for a harness nobody has tried.
- Slack and issue-tracker intake beyond GitHub.
- macOS and Windows runners; Linux Docker only.

## Open Factory Spec v0.1 primer

Warp published OFS on 2026-12-10 under MIT. The normative text is [SPEC.md](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md); field types are JSON Schema 2020-12 files in `schemas/`. Vendor the spec as a git submodule and treat SPEC.md and the schemas as the source of truth over this summary.

**Directory layout**

| Path | Required | Purpose |
| --- | --- | --- |
| `factory.yaml` | Yes, exactly one | `schemaVersion: "0.1"`, `name`, `repositories`, `workerDefaults`, optional `blueprint`, `secrets`, `networkPolicy`, `codeForges` |
| `workers/<name>/worker.md` | At least one | Frontmatter + body (system prompt). Exactly one has `workerRole: foreman` |
| `workers/<name>/skills/**` | No | Skills scoped to one worker |
| `skills/**` | No | Shared skills in `SKILL.md` format |
| `stages/<name>.md` | No | Blueprint stage prompts |
| `automations/<name>/automation.md` | No | `triggers` + body (run prompt) |
| `runners/<name>.yaml` | No | Sandbox: OS, `platform.linux.dockerImage`, setup commands |
| `webhooks/<name>.yaml` | No | `authMode`, `secretName`, `signatureScheme` |
| `scorers/<slug>/scorer.md` | No | LLM-as-judge: `labels`, `passingScore`, `samplingRate`, body = rubric |
| `benchmarks/<suite>/suite.yaml` + `tasks/<task>.yaml` | No | Tasks pinned to 40-character commit SHAs; `configurations` override model or harness |

**Rules that shape the implementation**

- Workers, automations, runners and webhooks take their identity from the path.
- Unknown keys are rejected, except `x-` prefixed ones. ofs-kit's own settings go under `x-ofs-kit`.
- Duplicate YAML keys must be rejected. Normalize CRLF and CR to LF. Do not follow symlinks.
- Inheritance order: `workerDefaults` → `worker.md` → `automation.md`. Omitted fields inherit.
- For `model`, `runner`, `networkPolicy` and `harness.type`, `null` inherits. For `harness.reasoningLevel` and `harness.auth`, `null` clears.
- `secrets` and `mcpServers` replace wholesale; an empty value clears. `requiredRepos` on an automation adds to the worker's list.
- `model` and `harness` are mutually exclusive; `workerDefaults` sets exactly one.
- `spawnableBy`: omitted = only the foreman spawns; `[]` = nobody; a list = exact allowlist. Forbidden when a blueprint exists.
- Blueprint: `blueprint.worker` is the foreman. Stages are leaves (`prompt`, inline or `{ file: }`) or nested scopes with `start` and `stages`. Same-worker stages run inline; other workers run as child runs with `inputs` and `outputs`. Conditional `to` edges are checked in order. `end` must be reachable from `start` in every scope.
- `gates` are ordered human pauses, optionally with `when`; edges can reference gate answers.
- Automations target `worker` (default foreman) or `stage`, never both. Schedules use `provider: schedule`, `event: cron_fired`, cron in UTC.
- Secret values never appear in factory files, only names.

The example in the spec's `docs/workers.md` already uses `harness: { type: claude-code, model: claude-opus-4-6, reasoningLevel: high, auth: { source: environment } }`. SPEC.md does not list allowed harness types; check `schemas/worker.schema.json`.

## Mapping OFS to Claude Code

Most OFS concepts have a direct Claude Code equivalent. The Blueprint state machine, gates and scorers do not, and need ofs-kit's own runtime. Check each Claude Code format against the current docs before coding, since they change often.

| OFS concept | Claude Code target | Fidelity | Notes |
| --- | --- | --- | --- |
| `skills/**`, `workers/*/skills/**` | `.claude/skills/<name>/SKILL.md` | Direct | Same Agent Skills format. Worker-scoped skills: prefix the name, or load only in that worker's run |
| `workers/<name>/worker.md` (custom) | `.claude/agents/<name>.md` subagent | Direct | Body → system prompt, `description` → description, `harness.model` → `model` |
| Foreman worker | Main session (`CLAUDE.md` section or `--append-system-prompt`) | Direct | Only the foreman spawns, which matches Claude Code's default |
| `spawnableBy` lists naming non-foreman workers | None in compile mode | Lossy | Warn in `compile`; supported in `run` mode, where ofs-kit spawns child runs itself |
| `harness.reasoningLevel` | Closest effort or thinking setting | Approximate | Document the mapping table in code |
| `mcpServers` | `.mcp.json`, or per-run config in `run` mode | Direct | Wholesale replace semantics apply |
| `secrets` | Environment variable names | Direct | Never write values; fail fast if a named variable is missing |
| `networkPolicy` | Docker network rules or devcontainer firewall | Partial | `{}` = deny all egress except the model API |
| `runners/<name>.yaml` | Docker image + setup commands | Direct (Linux) | macOS and Windows: reject with a clear error |
| `blueprint` stages and transitions | ofs-kit state machine driving Agent SDK sessions | Runtime only | `compile` can emit a lossy prompt describing the stages |
| `gates` | Terminal prompt locally; issue or PR comment in CI | Runtime only | Persist run state so a gate can resume later |
| `automations` with `schedule` | GitHub Actions `schedule` + `ofs-kit run` | Direct | Cron is UTC in both |
| `automations` with GitHub events | GitHub Actions workflow triggers | Direct | Map `provider: github` events and `filter` keys |
| `webhooks/*.yaml` | Out of scope for v1 | None | Needs a listener service |
| `scorers` | Separate judge call after a run | Runtime only | Apply `samplingRate` and `passingScore` |
| `benchmarks` | `ofs-kit bench`: check out SHA, run, score | Runtime only | Run each `configuration` as a variant |

## Architecture and tech stack

ofs-kit is a pnpm monorepo. Harness-agnostic logic lives in `core`; everything specific to one coding agent lives in its harness package. Package boundaries enforce this: `core` must never import a harness package.

| Package | npm name | Contains |
| --- | --- | --- |
| `packages/core` | `@ofs-kit/core` | Loader, validator, resolved model, `Harness` interface, Blueprint state machine, gates, run records, scorer and benchmark engine |
| `packages/cli` | `ofs-kit` (binary `ofs-kit`) | Commands; picks a harness package from the resolved `harness.type` |
| `packages/harness-claude-code` | `@ofs-kit/claude-code` | Compiler to `.claude/` config and GitHub workflows; runtime adapter on the Claude Agent SDK |
| `examples/*` | not published | Example factories, used as end-to-end tests |
| `vendor/open-factory-spec` | not published | The spec as a pinned git submodule |

Inside `core`, work flows through four layers:

1. **Loader**: walks the factory directory, parses YAML and frontmatter, rejects duplicate keys and symlinks, normalizes line endings. Output: a raw factory tree that keeps file paths for error messages.
2. **Validator**: runs the vendored JSON Schemas, then the cross-file rules (one foreman, runner references, blueprint reachability, scorer label rules, benchmark task matching). Output: a typed, fully resolved model with inheritance applied.
3. **Compiler** (per harness): turns the resolved model into native config. For Claude Code: `.claude/agents`, `.claude/skills`, `.mcp.json`, a `CLAUDE.md` foreman section, `.github/workflows/*.yml`.
4. **Runtime**: `core` drives the Blueprint state machine, gates, run records and scorers; the harness package starts and talks to agent sessions through the `Harness` interface.

Do the first version of the `Harness` interface from what Claude Code actually needs. Revise it when a second harness is added, not before.

**Stack**

- Node.js LTS, TypeScript (strict, project references), ESM, pnpm workspaces.
- `yaml` for parsing (supports duplicate-key errors and source positions).
- `ajv` with the 2020-12 draft for schema validation.
- `commander` for the CLI; `vitest` for tests.
- `@anthropic-ai/claude-agent-sdk`, as a dependency of `@ofs-kit/claude-code` only; Docker for runners.
- Changesets for versioning and publishing the packages.
- Run state as JSON files under `.ofs-kit/runs/<run-id>/`, so gates can resume and runs can be scored later.

**Testing**

- Golden tests: each fixture factory in `test/fixtures/` has its expected compile output checked in.
- Negative fixtures: one per normative rule, each asserting the exact error code and file path.
- Run Warp's [example factories](https://github.com/warpdotdev/warp-factory-examples) through `validate` in CI as a conformance smoke test.

## CLI commands

| Command | Does | Milestone |
| --- | --- | --- |
| `ofs-kit validate [dir]` | Load and validate a factory; exit non-zero with file:line errors | M1 |
| `ofs-kit init [--template <name>]` | Scaffold a minimal factory (foreman + one worker) or a named example | M1 |
| `ofs-kit compile [dir] --out <repo>` | Write Claude Code config and GitHub workflows; print a fidelity report of what was dropped | M2 |
| `ofs-kit run [--worker <w> \| --stage <s>] --prompt <text>` | Run the foreman (or a target) headlessly, following the Blueprint | M3 |
| `ofs-kit resume <run-id> --gate <name> --answer <json>` | Answer a human gate and continue the run | M3 |
| `ofs-kit runs [list \| show <id>]` | Inspect run records | M3 |
| `ofs-kit score <run-id>` | Apply matching scorers to a finished run | M4 |
| `ofs-kit bench <suite> [--config <name>]` | Run a benchmark suite and print a results table | M4 |

All commands support `--json` output so CI and other agents can consume results.

## Milestones

Each milestone ends with something usable and released on npm. No dates are set; this is a hobby project.

1. **M1: Validate.** Loader, schemas, all cross-file rules, `validate` and `init`. Done when every Warp example factory passes and every negative fixture fails with the right error.
2. **M2: Compile.** Workers, skills, MCP, foreman section and GitHub Actions workflows for schedule and GitHub-event automations. Done when a compiled repo works in an interactive Claude Code session and a scheduled workflow runs green.
3. **M3: Run.** Agent SDK harness, child runs with `inputs`/`outputs`, Blueprint state machine, gates with resume, Docker runners, run records. Done when `examples/issue-to-pr` takes a GitHub issue to a pull request with one human gate.
4. **M4: Measure.** Scorers with sampling, benchmark suites with SHA-pinned tasks and configurations, results output. Done when two model configurations can be compared on one suite.
5. **Later.** Webhook listener, more harnesses (Codex), a VS Code extension using the validator, upstream contributions to the spec.

## Example factories

Example factories live in `examples/` and double as end-to-end tests. They are plain OFS directories with nothing ofs-kit-specific outside `x-ofs-kit`, so they also run on any other OFS runtime.

- `examples/minimal/`: a foreman and one worker; the `init` default.
- `examples/issue-to-pr/`: triage, implement and review stages with one human gate; the M3 acceptance test.
- Workflow-specific factories, such as an AI-native SDLC factory, live in their own repositories and use ofs-kit as a dependency.

No feature in ofs-kit may exist only to serve one particular factory.

## Conventions and risks

**Conventions**

- Spec fidelity first: when SPEC.md and this brief disagree, SPEC.md wins. Cite the SPEC.md section in validator error codes.
- Never invent OFS fields. ofs-kit-only settings live under `x-ofs-kit`.
- Every lossy mapping is reported, never silent.
- Small PRs, conventional commits, tests with every rule.
- Branding: describe ofs-kit as "a toolkit for the Open Factory Spec" or "OFS-compatible". Do not use Warp's name or logo, or imply that Warp made or endorses it. Name harness packages after the harness (`@ofs-kit/claude-code`) without using "Claude" as a brand of the project.
- Licensing: ofs-kit is MIT. Keep Warp's MIT copyright notice with the vendored spec and schemas.

**Risks**

- OFS is v0.1 with two commits; expect breaking changes. Pin the spec submodule to a commit and track upstream.
- Warp, or other projects already planning OFS support, may ship a local runtime first. Moving fast on M1–M2 matters.
- Blueprint transitions are written in natural language, so the foreman model decides them. Log every transition decision for debugging.
- Headless runs execute commands without asking. Run workers only inside Docker runners.

## First task for this session

1. Initialize the monorepo: pnpm workspaces, TypeScript strict with project references, vitest, Changesets, MIT license, and a README stating the mission and the branding line above.
2. Create `packages/core` and `packages/cli` only. Leave `packages/harness-claude-code` for M2.
3. Add the spec as a submodule at `vendor/open-factory-spec`, pinned to the current commit.
4. Read SPEC.md and every file in `schemas/`, then write `docs/spec-notes.md` listing each normative rule with a proposed error code.
5. Build the loader in `core` and `ofs-kit validate` in `cli` against the schemas only; add cross-file rules one test at a time.
6. Stop and report which rules are covered, and any place where SPEC.md and the schemas disagree.
