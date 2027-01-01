# Feature: v0.2-live-permissions

Status: in progress

## Goal

One script, `npm run live-permissions`, that answers T1, T3, T4, T7, T8 and T9 of ADR-0023 with a signed-in Claude Code. Done means the maintainer has run it once and the answers stand in the ADR.

## Decisions

- 2026-12-30: The rules and hooks go in with `--settings`, not in a project's `.claude/settings.json`. Why: `claude -p` ignores a project's allow rules in a folder nobody has trusted ([permissions](https://code.claude.com/docs/en/permissions), "What runs before you trust a folder").
- 2026-12-30: A hook logs PreToolUse, PermissionRequest and both PostToolUse events, and the verdict comes from that log and the markers. Why: a command that was allowed but then failed leaves no marker, and Claude's own words prove nothing.
- 2026-12-30: Each run also tries a command with a plain rule and one without a rule; T8 has a run without `onFailure`, and a call that did not end with 0 proves no refusal. Why: a refusal could otherwise have another cause, such as a usage limit.
- 2026-12-30: Every command has its own npm script and exact rule instead of `npm test`. Why: one run can then tell its commands apart by their markers.
- 2027-01-01: T7 counts `classifier_request_started` in the debug log of two auto mode runs, one command with an exact rule and one without, with `CLAUDE_CODE_AUTO_MODE_SERVER=0`. Why: a command whose rule stays in effect never reaches the classifier, and the log has that line only when Claude Code asks the classifier itself ([permission modes](https://code.claude.com/docs/en/permission-modes)). From 16 February 2027 newer versions ignore the `0`; the control then makes no request and T7 stays open.
- 2027-01-01: The debug log stays in the temporary folder and the script takes only that count from it. Why: it can hold private details.

## Done

- The script, its dry run and its tests with a stand-in for `claude` (#168), and T7 (#282).
- 2027-01-01: The maintainer ran it with Claude Code 2.1.358 on macOS. All 12 claims hold; the results are in `docs/research/claude-code-reference.md`, §1.9.

## Next step

The answers go into ADR-0023 with the work on `relaxed`. Then set `Status: done`.

## Open questions

- Windows and Linux: it has run only on macOS.
- What a Claude Code older than 2.1.295 does with `onFailure` needs a run with such a version.
