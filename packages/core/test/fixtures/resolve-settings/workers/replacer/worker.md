---
workerRole: null
runner: large
secrets: [B, C]
mcpServers:
  tool:
    command: tool
    args: [--flag]
networkPolicy: {}
spawnableBy: [clearer]
x-ofs-kit:
  note: worker
---
