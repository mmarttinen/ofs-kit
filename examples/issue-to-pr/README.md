# issue-to-pr

An example factory written in the Open Factory Spec (OFS) v0.1. It takes a
GitHub issue to a reviewed pull request, with one human gate.

It is plain OFS: nothing in it is specific to ofs-kit, so any OFS runtime can
run it. It is also ofs-kit's acceptance factory: compile (M2) and run (M3) are
done when this factory works end to end.

## How it works

```
start → triage ─┬─ plan_approval gate (a human approves, asks for a revision, or rejects)
                ├─ revise  → triage
                ├─ approve → build → report → end
                └─ not actionable or reject → report → end

build:  start → implement → review ─┬─ changes requested (rounds 1–2) → implement
                                    └─ approved, or the third review   → end
```

| Worker | Role | Does |
| --- | --- | --- |
| `foreman` | foreman | Drives the blueprint, waits at the gate, reports on the issue |
| `triager` | triage | Reads the issue and the code, and posts a plan on the issue |
| `implementer` | implement | Implements the approved plan and opens a pull request (`reasoningLevel: high`) |
| `reviewer` | review | Reviews the pull request against the plan (a stronger model) |

Two automations start it:
- `issue-labeled` runs when an issue gets the `factory` label.
- `weekday-sweep` runs at 06:17 UTC on weekdays and picks up the oldest labeled issue the factory missed.

The shared skill `pull-requests` sets the branch and pull request conventions. The reviewer also has its own `review-checklist` skill.

## Using it

1. Copy the directory.
2. In `factory.yaml`, and in `requiredRepos` in each worker, replace `your-org/your-repo` with your repository.
3. Provide the secret named `GITHUB_TOKEN` to runs. The model credentials come from the environment (`auth.source: environment`).
4. Create a `factory` label in the repository.

Check it with `ofs-kit validate examples/issue-to-pr`.
