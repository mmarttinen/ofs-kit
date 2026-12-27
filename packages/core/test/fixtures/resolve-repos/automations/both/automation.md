---
requiredRepos:
  - owner: acme
    name: app
    codeForge: github
  - owner: acme
    name: app
    codeForge: gitlab
triggers:
  - provider: github
    event: issue_created
---
