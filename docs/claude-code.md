# Compiling a factory to Claude Code

`ofs-kit compile <factory> --out <repo>` turns a valid factory into Claude Code
agents and skills in a repository. Start the factory there with
`claude --agent <foreman>`: the main session is the foreman, and it starts the
other workers as subagents. You answer the gates.

Every successful run prints a **fidelity report**: each setting that has no
effect, works differently from what OFS describes, or needs something from you.
A setting that is lost without an entry there is a bug.

## What becomes what

Checked against the Claude Code docs and version 2.1.358 on 2026-12-31. Check
again before you change a mapping: these formats change often.

| OFS | Claude Code | Notes |
| --- | --- | --- |
| Every worker, the foreman included | `.claude/agents/<name>.md` | The body is the worker's prompt, plus generated sections (below). `description` falls back to the worker's name and role, because Claude Code skips agents without one |
| `model`, `harness.model` | `model` | `""` leaves it out: the foreman then runs on your default model, and any other worker on the model of whoever starts it |
| `harness.reasoningLevel` | `effort` | `low`, `medium`, `high`, `xhigh`, `max`; any other level is reported as dropped. Without one, a worker takes on the level of whoever starts it |
| `harness.auth` | none | Claude Code signs in once for everyone. A secret named after a variable it reads itself, such as `ANTHROPIC_API_KEY`, is reported as something to set |
| Another `harness.type` | none | The worker still runs on Claude Code, without its model, reasoning level and credentials, and that is reported |
| `mcpServers` | `mcpServers` in the agent file | A `url` becomes a `type: http` server; Claude Code falls back to SSE by itself |
| Who may start whom | `disallowedTools: Agent` for workers that may start nobody | Other workers are told which ones they may start |
| `skills/**`, `workers/<name>/skills/**` | `.claude/skills/<name>/` | With all the files in the skill's directory. Nested names are joined with `-`, and the frontmatter `name` always matches the directory |
| `blueprint` | Instructions in the agent files | See below |
| `secrets` | Environment variables you set | Reported with their names |
| `workerRole` | none | It only marks the foreman; the other roles have no meaning in OFS |
| `repositories`, `requiredRepos` | none | You start Claude Code in your own checkout |
| `runner`, `networkPolicy` | none | Reported as dropped |
| Automations, webhooks, scorers, benchmarks | none yet | Reported as dropped |

## Decisions

- **The foreman is an agent, not a `CLAUDE.md` section.** Subagents load
  `CLAUDE.md`, so a foreman section there would reach every worker.
- **Compile does not set `agent` in `.claude/settings.json`.** That would turn
  every Claude Code session in the repository into the foreman, including
  ordinary development. You start the foreman by name instead.
- **MCP servers go in the agent files, not `.mcp.json`.** `.mcp.json` would give
  every server to every worker. Subagents also inherit the servers of the main
  session, so each worker is denied the servers that only others declare.
  Claude Code starts servers from agent files only in a folder you have trusted.
- **A worker's skill keeps its name when it is free.** Claude Code has one set of
  skills for all agents. Only a skill whose name is taken gets the worker's name
  as a prefix, and the worker is told the new name.

## Blueprints

Each worker's file gets the parts of the blueprint that concern it:

- The worker that drives a scope gets its stages, gates and transitions. The
  foreman drives the root; a nested scope goes to that stage's worker.
- The worker that runs a leaf stage gets the stage's prompt. The driver only has
  to name the stage and pass its inputs, so prompts are never retold.

Workers follow this as instructions. Nothing enforces the order of the stages,
the round limits or the gates; that is what `ofs-kit run` (M3) is for.

Only the main session can ask you something. A gate inside a nested scope is
returned to the foreman, which asks you and then resumes the worker. Claude Code
lets workers start other workers three layers down by default, and
`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` changes that. The report says how deep a
factory goes. Some hosted environments set the variable to 1, which stops nested
scopes from working as written.

## Files ofs-kit writes

Compile writes only below `.claude/agents/` and `.claude/skills/`, plus
`.claude/ofs-kit.json`, a record of the files it wrote and their hashes. Commit
all of it. On the next run, ofs-kit updates its own files and deletes those the
factory no longer produces.

If a file is in the way that ofs-kit did not write, or that was edited since,
compile writes nothing and lists the conflicts. `--force` replaces those files,
and deletes edited ones that are no longer produced. A file that already had the
right content stays yours: ofs-kit neither records nor deletes it. Compile never
writes through a symlink. `--dry-run` shows the changes and the report without
writing.

A run that fails half way says how far it got. The record covers that case too,
so compiling again finishes the job.
