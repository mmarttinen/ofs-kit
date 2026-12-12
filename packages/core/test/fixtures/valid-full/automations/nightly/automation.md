---
stage: triage
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 3 * * *"
  - provider: schedule
    event: cron_fired
    schedule:
      name: weekly
      cron: "@weekly"
---
Run the nightly triage.
