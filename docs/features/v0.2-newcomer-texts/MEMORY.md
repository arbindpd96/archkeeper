# Feature: v0.2, texts a newcomer stumbles over

Status: in progress | Branch: fix/v0.2-newcomer-texts, against feat/v0.2-integration

## Goal

The texts a first-time user of 0.2.0 stumbled over say what they mean. Found by using the kit with only the README at hand.

## Decisions (never undo without asking)

- 2026-12-30: Where a `.gitignore` of the project ignores `.claude/settings.json`, init says so and how to change it, and doesn't say to commit; where only a list of the person's own does (`.git/info/exclude`, the global list), it says neither. Why: a commit without `.claude/` gives a team the lock but no settings, hooks or skills, and somebody who left it out for themselves wants it so. It is a row of its own, which no tape shows.
- 2026-12-30: "Commit what init wrote" shares one step with the restart. Why: the frames of doctor.tape and lifecycle.tape hold 22 rows, and init's output already fills them.
- 2026-12-30: init says to commit only when git reports uncommitted files after the apply. Why: without a repository, or in an ignored folder, nobody can follow the step.
- 2026-12-30: The guided run keeps its three closing lines, with no word on committing. Why: they are for one person starting out, and the first task comes next.
- 2026-12-30: The terminal says TypeScript/JavaScript for the stack `ts`, also in the reasons under `dropped` in `--json`. Flags, the config and the `stack` field keep `ts`. Why: a JavaScript project read "the ts stack" as a mistake.
- 2026-12-30: doctor cuts MEM-13 to one line when it prints, not in the finding. Why: `--json` keeps `why` and `fix`, so the report format does not change.
- 2026-12-30: uninstall still names every deny rule, in one list that breaks between rules at 100 columns: two rows instead of six. Why: ADR-0014 wants them listed, and a terminal or a GIF would break a single row inside a rule.

## Done

- [x] The texts, their tests, a line in `docs/doctor.md` and a changeset.

## Next step

Review of the draft PR. Its text holds the lines for the README under "Shared-file edits".

## Gotchas / don't try again

- `update` naming new modules, `modules enable` saying "Done" for a module that stays off, and doctor's one warning per hook are another branch's.

## Open questions

None.
