---
name: pull-requests
description: How this factory names branches and writes pull requests and issue comments.
---
# Pull requests

- Branch names: `factory/<issue-number>-<short-slug>`.
- Pull request title: the change in the imperative, under 70 characters.
- Pull request body:
  - `Fixes #<issue-number>` on the first line, so merging closes the issue.
  - What changed and why, in a few sentences.
  - How it was tested, with the commands run and their result.
- Issue comments: short and factual. Link the pull request; quote the plan or
  the findings rather than paraphrasing them.
- Use the `gh` CLI for GitHub operations.
