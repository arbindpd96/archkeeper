# Feature: v0.2-guided-start

Status: in progress | Branch: feat/v0.2-guided-start

## Goal

v0.2 milestone M8: a newcomer runs `init --guided`, answers a few plain questions, and the first agent session begins with a short guided first task. Done means the roadmap's "Beginner start" exit criteria hold, plain `init` passes its existing tests unchanged, and `npm run check` is green. The PR stays a draft until 0.1.0 is tagged.

## Decisions (never undo without asking)

- 2026-12-28: `--guided` turns its answers into init's own flags and module options (`guidedChoices`, a pure function), and the plain run goes on from there. Why: nothing below it can drift from plain init.
- 2026-12-29: It asks at most three questions: the typed line, the tracking and, only where the project holds files of another coding agent, whether the person uses that one too, in plain words and with only the agents found. It replaces the two questions of 2026-12-28, which waited for `init --agents`. Why: a newcomer without such files has nothing to answer, and the plain question names a flag.
- 2026-12-29: `optionAnswers` in `src/cli/init.ts` makes one object of the module options the guided answers and the agents record. Why: two spreads of `options` keep only the last, with no error.
- 2026-12-29: `--stop-check` answers the tracking question with "tests". Why: the other two answers failed after both questions, since their presets lack the stop check.
- 2026-12-28: The tracking question is skipped when `--preset` or the config names a preset, and the typed line when no first task is added. Why: plain init asks neither again, and an answer nobody uses should not be asked for.
- 2026-12-28: "Also run your tests" names the exact command and says it runs without asking, code the agent writes or downloads included; picking it is the yes ADR-0015 wants for the stop check. It is never the default, and is not offered without a detected command. Why: plain words must not hide that consent.
- 2026-12-28: A guided run skips the Superpowers and Spec Kit offer and the stop check's own question, and records no answer for them, so a later plain init may still ask. The git, guard and command questions and the yes stay. Why: those protect the person's files.
- 2026-12-28: The first task is a module, `first-task`, in no preset, that writes one create-only file. No hook, skill or always-on text. Why: the memory hook already shows an in-progress feature's next step, and a create-only file is the user's once written (ADR-0014).
- 2026-12-28: init writes no active-feature pointer: the hook finds the memory as the only one in progress. So the module is added only where `docs/features/` holds no memory outside `_` folders. Why: a second one in progress would leave none active, and someone who has features is no newcomer.
- 2026-12-28: The typed line is the module's `building` option, recorded in the config, and a template reads its own module's string options as `{{options.<name>}}`, each checked like every template value. Why: update renders the same module with no question to ask, and the renderer already took options.
- 2026-12-28: The typed line is cleaned by an allowlist: letters of any script, digits, spaces and everyday punctuation, 120 characters. A line that looks like a secret is dropped with a warning. Why: without `:`, `<`, `{`, `@`, backticks and line breaks it can form no marker, comment, variable, import or frontmatter; a list of bad patterns would miss one.
- 2026-12-28: The secret check also reads the typed line with hidden characters removed, and since 2026-12-29 private-use characters and accents too. Why: the security review typed a token split by a zero-width space; neither the raw nor the cleaned line looked like one, and it was written. The second look did the same with U+E000 and a combining mark.
- 2026-12-28: A string option a template reads may hold no hidden character, no `<!--` and at most 200 characters, and a skipped question in a project with a config records the default. Why: anyone who can commit the config can put text there, and a skip must not pass it off as the person's words.
- 2026-12-28: The first task is not added where `docs` or `docs/features` is a symlink. Why: the memory hook follows no link, so "start" would find nothing.
- 2026-12-28: The guided ending prints the stop check's line before its three. Why: whoever turned it on should read what runs and where the config sets it.
- 2026-12-28: The next step describes the report itself (what changed, what was run, what to check). Why: the `proof` module (M4) is not on main, and the text must hold without it.
- 2026-12-28: `guided.tape` uses `--yes` and shows no question. Why: a tape that answers a prompt stalled twice on the CI renderer (docs/mistakes.md, 2026-10-10).
- 2026-12-28: The module stays `internal` until the maintainer commits `guided.gif`. Why: `npm run demos` fails a demo without its GIF, and CI never commits one.
- 2026-12-28: v1.0's onboarding guide (M3) reuses `modules/first-task/files/first-task.md` as its last step, for a teammate who joins, so the walk-through is written once.

## Done

- [x] `init --guided`, the `first-task` module, the closing lines, tests, tape, changeset and architecture map; the README text is below, since PR #130 rewrites the README.
- [x] 2026-12-29: on top of `feat/v0.2-agent-skills` (#124), with the agents question wired in. #122 and #124 merge first.

## Next step

On top of #124 and main at 74ab0a3 the tarball is 302.7 kB on macOS, over the 300.0 kB cap, so `npm run package` fails: the maintainer decides where the room comes from (ADR-0017). After 0.1.0 is tagged and #122 and #124 are merged: merge `origin/main` into the branch and measure again. Then the maintainer pulls `guided.gif` from a demo-gifs run, shows it in the README's Quick start and replaces `internal` with `"demo": { "tape": "guided", "section": "Quick start" }`.

## Gotchas / don't try again

- Reading the active feature through the hook's `activeFeature` pulled the whole hook state writer into the CLI bundle and took the tarball to 301.1 kB. `regularFiles` answers the simpler question.
- The sandbox gives no pseudo-terminal, so `expect` cannot drive the prompts there. Clack's `text` was driven through streams instead: Enter gives an empty string, Ctrl+C a cancel.

- An unreadable folder under `docs/features/` ends a guided run with an unexpected EACCES error and nothing written, as every other use of `regularFiles` does. Left as is (security review, low).

## Shared-file edits

For `README.md`, once PR #130 is on main. In Quick start, after step 1:

> **New to coding agents?** Run this instead:
>
> ```bash
> npx archkeeper init --guided
> ```
>
> It asks up to three plain questions: what you are building, how much the agent should keep track of and, only where it finds files of another coding agent, whether you use that one too. It uses the usual defaults for the rest, still shows the plan and asks before writing. Then open Claude Code in the folder and say `start`: Claude walks you through one small change, tells you what it changed and checked, and saves your notes in `docs/features/first-task/MEMORY.md`. Steps 2 and 3 are for the features you build after that.

## Open questions

- The session-start hook asks Claude to confirm any memory it finds by its status alone, so a newcomer who says "start" may first be asked whether this is the right feature. Keep it, as the 2026-10-19 decision in v0.1-m5-memory says, or not for a memory init wrote?
- uninstall removes the first task while it is exactly as init wrote it, as it does every create-only doc, and keeps it once anything in it changed.
