---
"@ofs-kit/core": minor
---

Add the resolved model: `validateFactory()` now returns `resolved` for a valid factory, with SPEC.md §4 inheritance applied along `workerDefaults` → worker → automation (harness and `model` shorthand, runners, secrets, MCP servers, network policy, additive `requiredRepos`, skills precedence and automation targets). Types such as `ResolvedFactory`, `ResolvedWorker` and `ResolvedAutomation` are exported.
