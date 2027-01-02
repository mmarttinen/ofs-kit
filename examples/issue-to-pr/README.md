# issue-to-pr

An example factory written in the Open Factory Spec (OFS) v0.1. It takes a
GitHub issue to a reviewed pull request, with one human gate.

It is plain OFS with no ofs-kit extensions. It does depend on what OFS leaves
to the runtime: the `claude-code` harness, Linux Docker runners, and the
GitHub trigger and filter names. It is also ofs-kit's acceptance factory:
compile (M2) and run (M3) are done when this factory works end to end.

## How it works

```
start → triage, then the plan_approval gate if there is a plan
          ├─ answer 'revise'               → triage (with the feedback)
          ├─ answer 'approve'              → build → report → end
          └─ not actionable, or 'reject'   → report → end

build (driven by the implementer):
  start → implement ─┬─ plan does not hold up → end
                     └─ pull request open     → review ─┬─ changes requested (reviews 1–2) → implement
                                                        └─ approved, or the third review   → end
```

The gate is a pause inside the triage stage: a human answers it, and the
edges out of triage read the answer.

| Worker | Role | Does |
| --- | --- | --- |
| `foreman` | foreman | Drives the top level: triage, the gate, build, and the report on the issue |
| `triager` | triage | Reads the issue and the code, and posts a plan on the issue |
| `implementer` | implement | Implements the plan, opens a pull request, and drives the review loop (`reasoningLevel: high`) |
| `reviewer` | review | Reviews the pull request against the plan and posts a comment review (a stronger model) |

Two automations start it:
- `issue-labeled` runs when an issue gets the `factory` label.
- `weekday-sweep` runs at 06:17 UTC on weekdays and picks up the oldest labeled issue the factory missed.

The shared skill `pull-requests` sets the branch and pull request conventions. The reviewer also has its own `review-checklist` skill.

## Using it

1. Copy the directory.
2. Replace `your-org/your-repo` with your repository in `factory.yaml` and in the `requiredRepos` of the triager, implementer and reviewer.
3. Provide the secret named `GITHUB_TOKEN` to runs. The model credentials come from the environment (`auth.source: environment`).
4. Create a `factory` label in the repository.
5. Compile it into the repository, then start it there:
   ```sh
   ofs-kit compile <dir> --out <repo>
   cd <repo> && claude --agent foreman "Take issue #7 through the blueprint."
   ```
   The automations are not compiled yet, so you start each issue by hand.

Check your copy with `ofs-kit validate <dir>`. Until the CLI is published, build
ofs-kit and run `node packages/cli/dist/bin.js` in place of `ofs-kit`.
