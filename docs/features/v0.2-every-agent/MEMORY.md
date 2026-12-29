# Feature: v0.2-every-agent

Status: in progress | Branch: feat/v0.2-every-agent

## Goal

v0.2 M7: the kit's rules, feature memory and skills are useful in Codex, Cursor, GitHub Copilot and Gemini CLI as well as Claude Code, with an honest list of what works where. Two PRs: the rules, `GEMINI.md` and `--agents` first; the skills in `.agents/skills/` second, a draft until the maintainer's live check.

## Decisions (never undo without asking)

- 2026-12-28: Claude Code stays the base; there is no setup without it (question H). Why: presets, update and uninstall assume its files. A working answer, not yet confirmed by the maintainer.
- 2026-12-28: The README says "Tested" only for a tool a person ran, else "Per its documentation" (question I). Why: a claim nobody checked must not read as checked. A working answer, not yet confirmed by the maintainer.
- 2026-12-28: Every claim about a tool comes from its own documentation, with the page and the date, in `docs/research/other-agents.md`; the README table and init's notes follow it. Why: blog posts and compatibility lists disagree with the tools' own pages.
- 2026-12-28: A block names a slash command only in an aside, "(in Claude Code, `/x`)", after the duty in words, and `test/agent-blocks.test.ts` holds every AGENTS.md block to it. Why: other agents have no such commands.
- 2026-12-28: The safety block opens with a duty for any agent, to ask before a destructive command, and names the hooks and deny rules as Claude Code's. Why: elsewhere nothing enforces it.
- 2026-12-28: GEMINI.md is a block of `base` behind its boolean option `geminiCli`, not a module of its own and no new config key. Why: a `when` compares only a module's own boolean or string option, and `options` needs no config version bump (ADR-0014).
- 2026-12-28: The block holds only `@./AGENTS.md`. Why: it is the import form Gemini CLI documents, and a block of imports alone gets the checks CLAUDE.md's has: none where the user already imports the file, none through a link.
- 2026-12-28: `--agents` is the whole answer, as `--with` is: a list without gemini turns `geminiCli` off where it was on. Init removes nothing; the next `update` takes the block out.
- 2026-12-28: Init asks only while the project has no config, and records an option only when it differs. Why: a no records nothing, so a later run would ask again each time. The cost: a project set up before this version is never asked, and its user passes `--agents`.
- 2026-12-28: The question is one single-choice select: no, the detected set, each agent, or all four; other sets go through `--agents`. Why: `src/cli/prompts.ts`, which has no multi-select, belongs to the beginner start.
- 2026-12-28: Init says the guards and memory hooks are "built for Claude Code: do not count on them in another agent". Why: Cursor, Copilot CLI and VS Code document that they read the hooks in `.claude/settings.json`, so "run only in Claude Code" could be wrong there, and nobody has checked.
- 2026-12-28 (review): Init judges GEMINI.md by its text once the run is done, not by the plan's operation. Why: the plan also skips a block the user edited or deleted, so init said the import was there when it was not.
- 2026-12-28 (review): The possible failure of the kit's hooks in Copilot is written down, not fixed here. Why: hooks are outside this task, and the hook form is older than it.
- 2026-12-28 (PR 2): The option is `sharedSkills`, one in each module with skills, all set together when Codex or Gemini CLI is named. Why: a `when` compares only its own module's options with fixed values, so "Codex or Gemini CLI" must be decided by init.
- 2026-12-28 (PR 2): Each copy is a second target of the same template, with Claude Code's own keys and `$ARGUMENTS` left in. Why: the task asks for byte-identical files; whether the tools accept them is a live check.
- 2026-12-28 (PR 2): Init and update forget the lock entry of a file they no longer write when a link makes it the same file as one they do write (`withoutLinkedCopies`). Why: with `.agents/skills` linked to `.claude/skills`, removing the copies deleted Claude Code's skills; keeping the entry instead left it an old base, and uninstall then misjudged the file.
- 2026-12-29 (second look): When Copilot is named, init and the changeset say that the hooks may block its commands and edits, not tested. Why: "do not count on them" reads as "no protection", not as "may stop your work". The line comes after the guards line, which `adapters.tape` waits for.

## Done

- [x] Research note with sources, open points and live checks
- [x] AGENTS.md blocks that hold for any agent, with the test
- [x] GEMINI.md, `init --agents`, the question, detection and report
- [x] `adapters.tape`, architecture map, changeset; the README text is below, since PR #130 rewrites the README
- [x] Second PR: skills in `.agents/skills/`, with `test/agent-skills.test.ts`

## Next step

After 0.1.0 is tagged, the maintainer runs the live checks in `docs/research/other-agents.md`, Copilot's first two before anything else. Merge #122, then the skills PR (`feat/v0.2-agent-skills`), which stays a draft until the Codex and Gemini CLI checks pass; then render `adapters.gif` again, since init's lines for those two changed.

## Gotchas / don't try again

- With `geminiCli` off, `update` empties a GEMINI.md that held only the kit's block but leaves the empty file, as it does for every blocks file; `uninstall` with the block in place deletes it.
- After uninstall, a user's link from `.agents/skills` to the removed `.claude/skills` dangles, and the next `init --agents codex` stops and names it. A regular file where a kit folder must go is found only while writing, then rolled back, as for every kit folder.
- Codex CLI from 0.176.0 lists skills to the model by name only, so a skill's description no longer helps Codex pick it.

## Shared-file edits

For `README.md`, once PR #130 is on main. A section "Works with other coding agents" after "Works with Superpowers and Spec Kit", with `docs/media/adapters.gif` (alt text: "archkeeper init --yes --agents codex,cursor,copilot,gemini lists what each agent reads by its own documentation and says not to count on the guards there; then the GEMINI.md it wrote, which imports AGENTS.md"):

> archkeeper is built for Claude Code, and Codex, Cursor, GitHub Copilot and Gemini CLI can share the same rules, feature memory and decisions, which are plain Markdown. `init` asks whether you use one of them and suggests those your project has files of; `--agents codex,cursor,copilot,gemini` answers in a scripted run. Gemini CLI gets a `GEMINI.md` that imports `AGENTS.md`; text you already have there stays. For Codex and Gemini CLI, `init` also writes each skill to `.agents/skills/`, the same file as in `.claude/skills/`; a skill of yours with the same name stays as it is. `update` and `uninstall` treat these files like every other kit file.
>
> | Agent          | Your rules in `AGENTS.md`                        | The kit's skills                                  | Guards and memory hooks                                      | Checked               |
> | -------------- | ------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------ | --------------------- |
> | Claude Code    | Yes, through `CLAUDE.md`                         | Yes                                               | Yes                                                          | Tested                |
> | Codex          | Yes                                              | Yes, in `.agents/skills/`, with `--agents codex`  | No                                                           | Per its documentation |
> | Cursor         | Yes                                              | Yes                                               | Do not count on them: it says it loads them, nobody tried it | Per its documentation |
> | GitHub Copilot | Yes, in its cloud agent, its CLI and VS Code     | Yes                                               | Do not count on them: see the note below                     | Per its documentation |
> | Gemini CLI     | Yes, through `GEMINI.md`, with `--agents gemini` | Yes, in `.agents/skills/`, with `--agents gemini` | No                                                           | Per its documentation |
>
> "Per its documentation" means we read it in the tool's own documentation on 2026-12-28 and have not run it ourselves; the sources and what is still open are in [docs/research/other-agents.md](docs/research/other-agents.md). Without the hooks, an agent is only asked to be careful and to keep the memory up to date: nothing from archkeeper stops a dangerous command or reminds it, only the tool's own approvals do.
>
> Copilot's CLI and VS Code say they read `.claude/settings.json`, where the hooks are registered, and its cloud agent does not. The hooks are written for Claude Code, and by Copilot's documentation a hook that fails there denies the tool call, so they may block Copilot's commands and edits. Nobody has tried it yet.

The FAQ answer to "Does it work with Codex, Cursor, Gemini CLI or Copilot?":

> Yes, per their own documentation, for the rules, the feature memory and the decisions, which they read from `AGENTS.md` and `docs/`; we have not tested it in those tools. For Gemini CLI, run `npx archkeeper init --agents gemini`. The guards and the other hooks are for Claude Code, and may block Copilot's commands and edits. What works where has the details (a link to the section).

In "Works with Superpowers and Spec Kit", "Right after the preset it asks" becomes "After the preset it asks", since the agents question comes between.

## Open questions

- Questions H and I wait for the maintainer's word.
- Do the kit's hooks deny every tool call in Copilot CLI? See "Not verified" in the research note; it concerns 0.1.0 too.
- Should init ask a project set up before this version once?
- The live checks in `docs/research/other-agents.md`: nobody has run the kit in the four tools.
- Neither PR merges before 0.1.0 is tagged.
