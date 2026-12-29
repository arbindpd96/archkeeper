---
paths:
  - 'src/hooks/**'
  - 'modules/**/hooks/**'
---

# Hook script rules

- Read the payload from stdin as JSON; tolerate missing fields. Never crash on bad input.
- Fast: under 1 second for SessionStart, PreToolUse and PostToolUse. Only Stop may run tests.
- Respond with the documented JSON shape (`hookSpecificOutput.permissionDecision`, `additionalContext`, `decision: "block"`).
- A Stop hook must check `stop_hook_active` so it cannot loop.
- Write state only under `.archkeeper/local/` (gitignored), through `src/hooks/runtime/`.
- Test every rule with sample payloads (see `test/hook-*.test.ts`) before committing.
- `settings.json` allows `git diff/log/show *` without a prompt. That is safe only because guard-bash asks on `--output` and `--no-index`; keep that rule if the allow-list changes.
