# Feature: v0.3-inspect-e

Status: in progress | Branch: feat/v0.3-inspect-e (on feat/v0.2-integration, with feat/v0.3-inspect-a, -b, -c and -d merged in)

## Goal

Slices E and F of `inspect` (v0.3 M5, INS-3 and INS-4, ADR-0020): the check of a whole folder, the suite over every hostile recipe, and the command with its report, docs and tape. Done means every recipe gives its exit code, findings and places through the command, as text and as `--json`, and nothing starts, connects, writes or opens a file outside the folder.

## Decisions (never undo without asking)

- 2026-12-29: The suite runs the command, not only `inspectFolder`, on every recipe. Why: one run then proves the findings, the words, the JSON and the exit code.
- 2026-12-29: `--json` has three fields more than the plan: `hidesCommand` of a finding, the list `leftOut` and the count `filesNotNamed`. Why: the text report says all three, and a script should not know less.
- 2026-12-29: `root` in `--json` is the folder as the user named it, resolved. In the text it is in quotes unless it is plain. Why: scripts need the path, and a folder name must not pass for words of the kit.
- 2026-12-29: The sandbox is `off` when the user's own settings do not name it, and `unknown` only when they cannot be read. Why: it is off by default.
- 2026-12-29: Findings on one line keep the order of the file. Why: slice D no longer compares their texts, and the order of the file is easier to follow.
- 2026-12-29: `startedInside` compares folders by device and inode, and also counts a copy of the kit that lies in the folder. Why: two real paths can name one folder on macOS.
- 2026-12-29: The caps live only in `limits.ts`; `SkippedPlace` is what the reader passes over, `NotChecked` what a report lists. Why: two values or types of one name drift apart.
- 2026-12-29: Hidden characters are the last commit. Why: the owner has not decided on them, and one commit can be dropped.

## Done

- [x] `inspect.ts`, the command, its report, the schema, `docs/inspect.md`, the README section, the tape, the map rows and the changeset.
- [x] Each part switched off once: its test file failed every time.

## Next step

The security review of the draft PR. Then the maintainer pulls the GIF that CI renders; the README gets it, and `inspect` in `src/cli/commands.ts` gets its `demo` in place of `internal: true`.

## Shared-file edits

- `src/cli/project-root.ts`: the hint is a parameter. `src/cli/init-sandbox.ts`: `userSandbox`. `src/cli/doctor-view.ts`: `isAtOrBelow`.
- `src/core/doctor/audit/text-audit.ts`: `hiddenIn` is exported (last commit).

## Gotchas / don't try again

- `vitest run -u <file>` takes the file for the value of `-u` and runs the whole suite in update mode. Write `vitest run <file> -u`.
- The build's growth is the size that counts: a bundle of these files alone also holds code that doctor brings already.

## Open questions

- 50,000 folders, all empty, take about 6 s of CPU time on a busy Mac; the plan asked for 3 s for 50,000 entries, which files meet with 0.5 s.
- The owner's answers on ADR-0020: exit codes, `--json`, hidden characters.
