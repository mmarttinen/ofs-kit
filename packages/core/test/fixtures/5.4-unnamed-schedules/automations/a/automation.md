---
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 1 * * *"
  - provider: schedule
    event: cron_fired
    schedule:
      name: null
      cron: "0 2 * * *"
---
Go.
