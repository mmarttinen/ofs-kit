---
name: review-checklist
description: The checklist to work through when reviewing a pull request.
---
# Review checklist

1. **Plan.** Does the change do what the approved plan says, and nothing else?
2. **Correctness.** Trace the changed code paths with a concrete input. Look for
   off-by-one errors, unhandled empty or missing values, and error paths that
   swallow failures.
3. **Tests.** Is every changed behavior covered by a test that would fail
   without the change? Did the test suite pass?
4. **Conventions.** Does the change follow the repository's documented
   conventions (its README, CONTRIBUTING or agent instructions)?
5. **Scope.** Flag unrelated edits, debug output and leftover files.

For each finding, give the file and line, what is wrong, and a concrete case
that shows it. Leave out style preferences the repository does not state.
