---
workerRole: implement
harness:
  type: claude-code
  model: ""
  reasoningLevel: High
  auth:
    source: secret
    secretName: CODER_KEY
mcpServers:
  tool:
    command: tool
    args: [--flag]
    env:
      TOKEN: ${TOKEN}
x-worker: 1
---
You write code in the house style.
