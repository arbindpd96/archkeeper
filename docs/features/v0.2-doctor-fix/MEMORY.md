# Feature: v0.2 M2, guided fixes, slice F (the /doctor-fix skill)

Status: in progress | Branch: feat/v0.2-fix-f, against feat/v0.2-integration

## Goal

`/doctor-fix` explains what `doctor` finds in the memory files, drafts the smallest change for each finding and hands the drafts to `fix propose`. It never edits a memory file and never runs `fix` (ADR-0019, proposed).

## Decisions (never undo without asking)

- 2026-12-29: A module of its own, `modules/doctor-fix/`, with no `allowed-tools` and `disable-model-invocation: true`. Why: ADR-0019; its description then costs no always-on context.
- 2026-12-29: In no preset until slice G. Why: `fix` does not exist yet, so a preset would install a skill that calls a missing command, and the golden trees belong to the wiring slice.
- 2026-12-29: The skill names the state folder once, as the path of the proposal, "the only file you write". Why: a test can then hold that it names nothing else there.
- 2026-12-29: The two hints of the owner's item 6b are skill text only: wording tied to a phase, and instructions that contradict each other. The skill shows them and asks, and drafts nothing.
- 2026-12-29: Not in `.agents/skills/`, like `/resolve` (decided by the manager).

## Done

- [x] The skill, its module, `test/doctor-fix-module.test.ts` and the module's snapshot
- [x] Nine rules broken once each; the test file failed each time
- [x] `doctor-fix.tape`, marked live, not recorded

## Next step

Slice G sets the presets in `module.json`, in `test/modules.test.ts` and in the first test of `test/doctor-fix-module.test.ts`, updates the golden trees and makes the shared-file edits below.

## Gotchas / don't try again

- The skill says "an exclamation mark" in words: `skillProblems` refuses the character right before a code span.
- The tests hold the skill's text, not what a model does with it. Nobody has run it in a live session.
- `doctor-fix.tape` was never played. It types `init --yes` as if the module were in the default preset, and waits for three texts of `fix`, which slice D writes: "Write this change", "takes this back", and yes one step above the preselected no.

## Open questions

- For slice C: may `new` be empty? The skill tells the agent to delete lines that way, with their line break at the end of `old`.

## Shared-file edits

- `docs/architecture.md`: a row for the module, and `/doctor-fix` in the row on `.claude/skills/*` and in the sentence on `.agents/skills/`.
- `docs/other-agents.md`: `/doctor-fix` beside `/resolve`, as a skill for Claude Code only.
- `README.md`: `/doctor-fix` in the tree of skills, and the section that shows `doctor-fix.gif`; then `"demo"` replaces `"internal": true` in the manifest.
- `docs/ROADMAP.md`: the manager's.
- The changeset, with the `fix` command.
