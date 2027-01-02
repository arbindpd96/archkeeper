---
# prettier-ignore
paths:
  - "**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"
---

# JavaScript and TypeScript standards

Linters cover the rest. The project's own rules, and code that differs on purpose, come first.

- **Complexity.** Decide in a pure function and do the I/O in its caller, so the logic is tested without mocks. Split a function whose boolean parameter picks between two behaviours. Extract a helper only when its name says more than its body.
- **Naming.** Use the word the project already has for a thing; search before you coin a synonym. Put the unit in the name (`timeoutMs`, `sizeBytes`). Name a file after what it holds, never "utils" or "helpers".
- **Errors.** Catch only where you can recover or add context. Never turn a failure into an empty list, `null` or a default: the caller cannot tell it from a real result. Say in the message which value was wrong and what to do about it.
- **Comments.** Write why, not what: a limit from outside, an order that matters, the simpler way that failed. Never describe your change or the code it replaced; that belongs in the commit.
- **Test runs.** Run the tests with the short reporter first (`vitest run --reporter=dot`, `jest --silent`); rerun one failing file alone to see its full output.
