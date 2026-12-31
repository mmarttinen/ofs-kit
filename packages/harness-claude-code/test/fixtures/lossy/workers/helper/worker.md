---
spawnableBy: [coder]
harness:
  type: claude-code
  reasoningLevel: minimal
  auth:
    source: secret
    secretName: ANTHROPIC_API_KEY
requiredRepos:
  - owner: acme
    name: docs
secrets: []
mcpServers: {}
---
