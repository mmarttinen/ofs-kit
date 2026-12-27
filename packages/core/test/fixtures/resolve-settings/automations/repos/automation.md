---
displayName: Repositories
worker: foreman
secrets: [C]
runner: null
requiredRepos:
  - owner: acme
    name: app
    codeForge: github
  - owner: acme
    name: docs
triggers:
  - provider: github
    event: issue_created
---
Prepare both.
