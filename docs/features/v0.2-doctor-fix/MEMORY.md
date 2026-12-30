# Feature: v0.2 M2, guided fixes, slice F (the /doctor-fix skill)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-fix-f, against feat/v0.2-integration

## Goal

`/doctor-fix` explains what `doctor` finds in the memory files, drafts the smallest change for each finding and hands the drafts to `fix propose`. It never edits a memory file and never runs `fix` (ADR-0019).

## Decisions (never undo without asking)

- 2026-12-29: A module of its own, `modules/doctor-fix/`, with no `allowed-tools` and `disable-model-invocation: true`. Why: ADR-0019; its description then costs no always-on context.
- 2026-12-29: In no preset until slice G. Why: `fix` does not exist yet, so a preset would install a skill that calls a missing command, and the golden trees belong to the wiring slice.
- 2026-12-29: The skill names the state folder once, as the path of the proposal, "the only file you write". Why: a test can then hold that it names nothing else there.
- 2026-12-29: The two hints of the owner's item 6b are skill text only: wording tied to a phase, and instructions that contradict each other. The skill shows them and asks, and drafts nothing.
- 2026-12-29: Not in `.agents/skills/`, like `/resolve` (decided by the manager).
- 2026-12-29: No draft for MEM-26 and MEM-27, nor where doctor's fix changes another file, such as MEM-36 (review of #170). Why: a draft for a secret copies it into the proposal, and a draft in the memory file for MEM-36 would weaken the user's own rule.

## Done

- [x] The skill, its module, `test/doctor-fix-module.test.ts` and the module's snapshot
- [x] Nine rules broken once each; the test file failed each time

## Next step

Slice G is written: the module is in every preset, and the tape and the shared-file edits below are in. Left: a person records `doctor-fix.gif`, the README shows it, and `"demo"` replaces `"internal": true`.

## Gotchas / don't try again

- The skill says "an exclamation mark" in words: `skillProblems` refuses the character right before a code span.
- The tests hold the skill's text, not what a model does with it. Nobody has run it in a live session.
- The tape cannot ship before `fix` exists: `test/live-tapes.test.ts` plays every live tape's own commands, so it failed on CI (#170). Nor can that test answer the questions `fix` asks; `compose` is left out there for the same reason.

## Open questions

None. Slice B's format takes an empty `new`, which the skill uses to delete lines.

## The tape, for slice G

`docs/media/tapes/doctor-fix.tape`, never played. It types `init --yes` as if the module were in the default preset, and waits for texts of `fix` that slice D writes: "Write this change", with yes one step above the preselected no, and "takes this back". It waits for `fix --undo`, which only the skill's closing message names: the words "own terminal" are also in the description, which the menu may show. Add a test that the tape is live and goes from `/doctor-fix` over `/exit` to `fix`.

```text
# live
# repo
# Guided fixes: init sets the project up; the user adds an import with a wrong path to CLAUDE.md, which Claude Code would
# skip without a word. In Claude Code, /doctor-fix explains the finding, drafts the new line and hands it to fix propose.
# Then, back in the terminal, fix shows the diff and asks; the user moves from no, which is preselected, up to yes, and
# doctor finds no error.
# The GIF may run 30 s, so the tape waits on the screen instead of sleeping. When recording, answer Claude Code's own
# questions before the write and the two commands (none shows if the session allows them), answer the skill if it asks
# which path was meant, and check two texts: Claude Code's prompt, and the question fix asks.
# The frame is taller than the shared one, since init adds a 4-row warning where ~/.claude/settings.json turns the
# sandbox on.
# fixture: ts-app
Set Height 700
Set TypingSpeed 20ms
Type "{{brand.binName}} init --yes"
Enter
Wait+Screen /start your first feature/
Type "echo 'Use named exports.' > docs/style.md && echo '@docs/styel.md' >> CLAUDE.md"
Enter
Type "clear && claude"
Enter
Wait+Screen /for shortcuts/
Type "/doctor-fix"
Enter
Wait+Screen@180s /fix --undo/
Sleep 3s
Type "/exit"
Enter
Type "clear && {{brand.binName}} fix"
Enter
Wait+Screen /Write this change/
Sleep 3s
Up
Enter
Wait+Screen /takes this back/
Sleep 2s
Type "clear && {{brand.binName}} doctor"
Enter
Wait+Screen /score 100 of 100/
Sleep 2s
```

## Shared-file edits

- `docs/architecture.md`: a row for the module, and `/doctor-fix` in the row on `.claude/skills/*` and in the sentence on `.agents/skills/`.
- `docs/other-agents.md`: `/doctor-fix` beside `/resolve`, as a skill for Claude Code only.
- `README.md`: `/doctor-fix` in the tree of skills, and the section that shows `doctor-fix.gif`; then `"demo"` replaces `"internal": true` in the manifest.
- `docs/ROADMAP.md`: the manager's.
- The changeset, with the `fix` command.
