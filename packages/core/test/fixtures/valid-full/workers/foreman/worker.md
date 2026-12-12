---
workerRole: foreman
harness:
  type: claude-code
  model: some-model
  reasoningLevel: high
  auth:
    source: environment
runner: linux
requiredRepos:
  - owner: acme
    name: app
x-ofs-kit: {}
---
You are the foreman.
