---
worker: foreman
harness:
  auth:
    source: environment
triggers:
  - provider: github
    event: issue_created
---
