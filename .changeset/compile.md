---
"@ofs-kit/claude-code": minor
"@ofs-kit/cli": minor
"@ofs-kit/core": minor
---

Add `ofs-kit compile <factory> --out <repo>`: compiles a factory to Claude Code agents and skills that you start with `claude --agent <foreman>`, and prints a fidelity report of everything that does not carry over exactly. The compiler is the new package `@ofs-kit/claude-code`. `@ofs-kit/core` exports `readStagePrompt`.
