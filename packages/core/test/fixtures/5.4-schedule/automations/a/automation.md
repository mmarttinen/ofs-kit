---
triggers:
  - provider: schedule
    event: cron_fired
  - provider: github
    event: issue_created
    schedule:
      cron: "0 * * * *"
---
Go.
