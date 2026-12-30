# Feature: v0.2-doctor-audit

Status: in progress | Branch: feat/v0.2-doctor-audit

## Goal

v0.2 milestone M2, two items: `doctor`'s audit mode for a project without the kit, and its memory-file audit checks (package DOC-1). Done means it works with neither config nor lock, writes nothing, makes no network call and starts nothing from the project, each check has a seeded and a quiet row, and in a project with the kit `doctor` behaves exactly as before.

## Decisions (never undo without asking)

- 2026-12-29: the audit runs only where neither config nor lock is there, no folder above in the repository is set up, and the kit's state and hook folders are absent. Why: an install that lost its config and its lock must not pass for a plain project, whose report says nothing about hooks. Such a project is refused as before.
- 2026-12-29: an installed project gets none of the new checks yet. Why: the task says `doctor` there behaves exactly as today. Turning them on for installs is a question for the owner below. Answered 2026-12-30: yes, and built (v0.2-doctor-install-checks).
- 2026-12-29: the audit gives MEM-01 to MEM-19 unchanged, and these. An error stays what Claude Code certainly loads wrongly, so none of them is one.

  | ID     | Finds                                                                       | Severity                                                              |
  | ------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
  | MEM-20 | an import of a folder or a binary file                                      | warning; a note for a folder named in a sentence                      |
  | MEM-21 | an import of a file that holds secrets or personal settings, by its name    | warning                                                               |
  | MEM-22 | rule frontmatter that Claude Code ignores                                   | warning                                                               |
  | MEM-23 | a file in `.claude/rules/` that is never loaded                             | warning; a note for `.MD`                                             |
  | MEM-24 | `paths:` outside `.claude/rules/`                                           | note                                                                  |
  | MEM-25 | a `claudeMdExcludes` pattern that matches the project's own CLAUDE.md files | warning; a note where glob engines differ on names with a dot         |
  | MEM-26 | a likely secret in a loaded text                                            | warning                                                               |
  | MEM-27 | characters no editor shows                                                  | warning                                                               |
  | MEM-28 | a `make` or `just` target that is not there                                 | warning; a note in a document, or where another such file may have it |
  | MEM-29 | an install with another package manager than the project's                  | warning; a note in a document, or in a sentence about what it does    |
  | MEM-31 | instruction files Claude Code loads late or never                           | note                                                                  |

- 2026-12-29: MEM-30 is left free. The IDs are a format the owner signs off before they ship (launch plan, owner item 11).
- 2026-12-29: MEM-25 replaces MEM-19 only for a settings file whose every pattern doctor can match; a pattern with braces, brackets or `!` keeps MEM-19. No memory finding is an error while the setting is there, as before.
- 2026-12-29: MEM-26 uses the kit's one list of secret patterns, and leaves out words of examples (EXAMPLE, localhost, a user that is its own password) and the header of a key without its body. A line with the kit's allow-secret mark is left out too. Neither MEM-26 nor MEM-27 prints what it found.
- 2026-12-29: a Makefile or justfile is read as text and never run. Where an include, a pattern rule, a computed target or a `.DEFAULT` rule may define more, the audit says nothing; where the file cannot be read it gives MEM-19.
- 2026-12-29: MEM-29 needs one certain package manager: the only one the lockfiles name, with no other in package.json. A guide that also gives the right command is left alone.
- 2026-12-29, after the independent review: MEM-29 says nothing after a "not", since its fix would then forbid the right command, and for a frozen install such as `npm ci` it names the frozen install of the project's manager.
- 2026-12-29, after the review: an audit refuses a folder below `~/.claude`, as `~/.claude` itself is refused. Why: the files there are the user's own. An install there is checked as before.
- 2026-12-29, after the review: MEM-27 reports a joiner or a variation selector after a Latin, Greek or Cyrillic letter, and any two in a row; one after an emoji, a keycap's digit or a script that joins its letters is normal. So is a single zero-width space between letters of Thai, Khmer, Lao or Myanmar.
- 2026-12-29, after the review: MEM-26 looks at the parts of a word that holds a sample word, so a real token beside `example` is found; a URL still counts as a whole, with its host. MEM-28 says nothing of a `make` target with a file `<target>.*` beside the Makefile, which make may build by a rule of its own.

## Done

- [x] The core checks in `src/core/doctor/audit/`, the mode in `src/cli/doctor.ts`, their tests, the tape and its test, the changeset.
- [x] Tried read-only on the three examples, the fixtures `existing-claude` and `monorepo`, this repository, this repository with 18 of its documents imported (about 160,000 tokens), and a made-up pnpm monorepo. Two false alarms came of it and are fixed: "`npm install` breaks the workspace" was a warning, and a fix listed Makefile variables as targets.
- [x] The review's one major and seven minor findings are fixed, each with a test that fails without its fix. A crash found while timing the patterns, on a Makefile with very many names on one line, is fixed too. `main` with #138 (509ba8c) and the head of #129 (c289ffa) are merged into the branch.
- [x] Under the e2e network stub the built bin made no connection and started only git; the project and a fake home folder were unchanged.

## Next step

Read the CI of draft PR #139 and fix what fails, except a macOS job that got no machine; on 2026-12-29 it was still pending. Then a second look at the fixes. After 0.1.0 is tagged and #129 is on `main`: merge `main`, make the shared-file edits below in one last commit, run the full check, and have `doctor-audit.gif` rendered. Then DOC-2.

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`, a row for each file in `src/core/doctor/audit/`:
  - `audit-checks.ts`: `auditFindings(view, root)`: what doctor finds in a project without the kit, MEM-01 to MEM-19 with MEM-20 to MEM-29 and MEM-31.
  - `import-audit.ts`: MEM-20 and MEM-21, an import of a folder, a binary file or a private file, which is never opened.
  - `rule-audit.ts`: MEM-22 to MEM-24, rule frontmatter that Claude Code ignores, a rule it never loads, and an idle `paths:`.
  - `exclude-audit.ts` and `glob.ts`: MEM-25, a `claudeMdExcludes` pattern that matches the project's own memory files, and the globs every engine reads alike.
  - `text-audit.ts`: MEM-26 and MEM-27, a likely secret and hidden characters, neither printed.
  - `command-audit.ts` and `task-files.ts`: MEM-28 and MEM-29, a make or just target that is not there and an install with another package manager; a Makefile's targets read as text.
  - `reach-audit.ts`: MEM-31, instruction files that load late or never.
- `docs/architecture.md`, the row of `src/cli/doctor.ts` and the paragraph on `doctor`: it audits a project with neither config nor lock, and refuses one only where a folder of the kit is left or a folder above is set up.
- `docs/decisions.md`: the default "`doctor` refuses in a project with neither config nor lock" is lifted by the audit mode, as it says v0.2 would.
- `README.md`, for the doctor section: "Not using the kit? Run `npx archkeeper doctor` in any project. It checks the memory files Claude Code loads there, changes nothing and stays offline.", with `doctor-audit.gif`.
- `docs/ROADMAP.md`, for the manager: tick the M2 items "doctor audit mode" and "doctor memory-file audit checks".

## Gotchas / don't try again

- No two runs in a pattern may match the same character side by side, as in `[ \t]*\[?[ \t]*`, and none may start at every character of a long word: two such patterns made a 100 kB file take 5 to 15 s. The speed test holds both files.
- No `push(...names)` with names from a file: a Makefile with 1 MB of names on one line overflowed the stack. Every pattern of the audit was timed on 1 MB of its worst text, and the slowest took 0.4 s.
- A finding may not quote a pattern, a secret or a hidden character. `named` and `shown` escape and cut every name.
- `isAlone` reads only 40 characters around an import. Splitting the whole text for each import grows with the square of a line full of them.
- Limits: the words that mark a sentence about an install are English only. `.mdc` files in `.cursor/rules` are noted as one folder. MEM-28 does not follow `cd`. A nested CLAUDE.md in a fixture folder is noted by MEM-31 like any other.

## Open questions

Answered by the owner on 2026-12-30:

- Signed off: the IDs MEM-20 to MEM-29 and MEM-31 with their severities; MEM-30 stays free.
- An installed project gets these checks too, from 0.2.0. Built in [v0.2-doctor-install-checks](../v0.2-doctor-install-checks/MEMORY.md).
- `--json` says whether a run checked an install or audited a project without one, on the one rise of `reportVersion` to 2. **Not built yet:** `doctor.ts` knows the mode, and the report has no field for it.
