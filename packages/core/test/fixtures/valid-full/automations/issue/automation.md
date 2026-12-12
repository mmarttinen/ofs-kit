---
worker: implementer
requiredRepos:
  - owner: acme
    name: app
    codeForge: github
triggers:
  - provider: github
    event: issue_created
    filter:
      label: bug
---
Fix the issue.
