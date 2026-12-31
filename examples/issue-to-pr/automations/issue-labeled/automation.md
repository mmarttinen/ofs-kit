---
displayName: Issue labeled for the factory
triggers:
  - provider: github
    event: issue_labeled
    filter:
      labels:
        in:
          - factory
---
Take the issue that was just labeled `factory` through the blueprint, starting
at triage.
