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
- 2026-12-29: Hidden characters are one commit of their own, `eec53a8`. Why: one commit can be reverted, and the owner had not decided on them. The owner approved them on 2026-12-30 (ADR-0020).
- 2026-12-29: Every check gets every folder; none is left out for having no `.claude`. Why: the kit's config can lie in such a folder, and leaving it out lost findings once slice C read it everywhere.
- 2026-12-29: Nothing is looked up in a folder that the walk read to its end and found empty. Why: it halves the time of the slowest walk, and needs no comparing of names, which only the file system may do.
- 2026-12-29: No hook is the kit's own beside settings that set a variable which can choose a program, or that were not read. Why: either can change what the hook starts.
- 2026-12-29: Settings and `.mcp.json` files are read before the kit's scripts, and a script of another size is not opened. Why: the cap on all bytes is for the files that hold the configuration.
- 2026-12-29: Scripts of another version of the kit are one finding for each folder, with a count (manager).
- 2026-12-29: The sandbox line and `sandbox.folder` in `--json` say what the folder's own two settings files say. Why: ADR-0020, R10. Which file wins is not documented, so the report does not claim it.
- 2026-12-29: All of inspect may take 18 kB gzipped (manager); it takes 17.9 kB.

## Done

- [x] `inspect.ts`, the command, its report, the schema, `docs/inspect.md`, the README section, the tape, the map rows and the changeset.
- [x] Recipes `kit-below`, `kit-config` and `many-below`, from the reviews of slices B and C.
- [x] `test/e2e/inspect.e2e.ts`: the packed kit calls each hook of a fresh install the kit's, with the real bundles.
- [x] Each part switched off once: its test file failed every time.
- [x] The fixes from the security review, with the recipes `kit-program`, `kit-unread`, `kit-places` and `many-in-config`.

## Next step

CI on the fixes. Then the maintainer pulls the GIF that CI renders; the README gets it, and `inspect` in `src/cli/commands.ts` gets its `demo` in place of `internal: true`.

## Shared-file edits

- `src/cli/project-root.ts`: the hint is a parameter. `src/cli/init-sandbox.ts`: `userSandbox`. `src/cli/doctor-view.ts`: `isAtOrBelow`.
- `src/core/doctor/audit/text-audit.ts`: `hiddenIn` is exported (`eec53a8`).
- `src/cli/inspect-lookup.ts`, `inspect-walk.ts` and `inspect-view.ts` (slice A): the folders found empty. Sentences in slice C's findings are shorter.

## Gotchas / don't try again

- The view keeps each text by the path asked for. Kept by the file it leads to, many links to one large file would each be parsed and count once towards the cap.
- `vitest run -u <file>` takes the file for the value of `-u` and runs the whole suite in update mode. Write `vitest run <file> -u`.
- The build's growth is the size that counts: a bundle of these files alone also holds code that doctor brings already.

## Open questions

- What a hostile folder can cost, in CPU time on a busy Mac, where one project varies up to twofold; the plan asked for 3 s for 50,000 entries:
  - 50,000 files: 0.5 s. 50,000 empty folders: 2.9 to 5.4 s, 6 to 8 s before.
  - 25,000 folders with a file each: 4.0 s. 16,600 folders with a `.claude` that holds a file: 9.9 s, the slowest found. Most of it is the file system answering about 15 to 30 names in each folder.
  - 32 settings files of 1 MB: 8.6 s, all of it reading JSON.
- For the owner, who accepted ADR-0020 on 2026-12-30 without having seen these: `root` in `--json` as it is, neither escaped nor cut (the ADR's note of 2026-12-29), and the fields beyond the plan, `hidesCommand`, `leftOut`, `filesNotNamed` and `sandbox.folder`, and what stands in brackets in the ADR's note of 2026-12-30.
