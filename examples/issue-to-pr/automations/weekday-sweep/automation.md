---
displayName: Weekday sweep for missed issues
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      name: weekdays
      cron: "17 6 * * 1-5"
---
Find open issues labeled `factory` that have no linked pull request and no
comment from this factory. Take the oldest one through the blueprint, starting
at triage. If there are none, do nothing.
