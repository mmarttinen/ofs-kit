# ofs-kit

**A toolkit for the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) (OFS).**

ofs-kit reads, validates, compiles and runs OFS factory definitions on your own
machine or in CI, with your own subscription or API key. It is general-purpose:
it knows nothing about any particular workflow. A workflow, such as an
issue-to-pull-request pipeline, is just a factory written in OFS and run by
ofs-kit.

> ofs-kit is an independent, OFS-compatible project. It is not made, endorsed
> or supported by the authors of the Open Factory Spec.

## Status

Early development, targeting OFS v0.1. Nothing is published yet.

| Milestone | Scope | Status |
| --- | --- | --- |
| M1 Validate | Loader, JSON Schema and cross-file rules, `ofs-kit validate`, `ofs-kit init` | In progress |
| M2 Compile | Factory → native coding-agent config and GitHub Actions workflows | In progress: `ofs-kit compile` works for interactive use |
| M3 Run | Headless runs: foreman, workers, Blueprint stages, human gates | Planned |
| M4 Measure | Scorers and benchmark suites | Planned |

The first supported coding-agent harness is Claude Code.

## Packages

| Package | npm | Contents |
| --- | --- | --- |
| [`packages/core`](packages/core) | `@ofs-kit/core` | Loader, validator, resolved model, runtime engine (harness-agnostic) |
| [`packages/harness-claude-code`](packages/harness-claude-code) | `@ofs-kit/claude-code` | Compiler to Claude Code agents and skills |
| [`packages/cli`](packages/cli) | `@ofs-kit/cli` | The `ofs-kit` command |

## Usage

```sh
npm install -g @ofs-kit/cli             # or run once: npx @ofs-kit/cli validate
ofs-kit validate path/to/factory        # human-readable diagnostics, exit 1 on errors
ofs-kit validate path/to/factory --json # machine-readable diagnostics

ofs-kit compile path/to/factory --out path/to/repo # write Claude Code agents and skills
cd path/to/repo && claude --agent foreman          # run the factory; you answer its gates
```

See [Compiling a factory to Claude Code](docs/claude-code.md) for what carries
over, and [`examples/issue-to-pr`](examples/issue-to-pr) for a complete factory.

## Development

Requires Node.js 22 or later and pnpm.

```sh
git clone --recurse-submodules https://github.com/mmarttinen/ofs-kit
cd ofs-kit
pnpm install
pnpm build
pnpm test
```

The specification is vendored as a git submodule at
[`vendor/open-factory-spec`](vendor/open-factory-spec), pinned to a commit.
SPEC.md and its JSON Schemas are the source of truth for validation;
[`docs/spec-notes.md`](docs/spec-notes.md) maps each normative rule to an
ofs-kit error code.

## License

MIT. The vendored specification and schemas keep their own MIT copyright
notice.
