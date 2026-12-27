---
workerRole: foreman
requiredRepos:
  - owner: acme
    name: app
    codeForge: github
  - owner: acme
    name: tool
    codeForge: gitlab
---
An exact forge match wins; a repository of unknown forge is the fallback.
