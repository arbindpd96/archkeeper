# Check

`npx archkeeper check` checks two things: what archkeeper installed, and the memory files Claude Code loads, such as `CLAUDE.md` and `AGENTS.md`. It changes nothing.

In a terminal you get the score, the three findings that matter most, each with its place and a fix, and how many more there are. Add `--verbose` to see every finding and note with its reason. A pipe, a file and CI always get the whole report:

```text
Errors:
CLAUDE.md:16: @docs/style-guide.md names a file that does not exist, so Claude Code loads nothing for this import. (MEM-01)
Why: an import is looked up from the folder of the file that holds it, and a missing one is skipped without a message.
Try: correct the path, or delete the line.
```

It works in any project, set up with archkeeper or not. The memory files get the same checks and the same score in both. The checks of the install run only where there is one.

<p align="center"><img src="media/check.gif" alt="archkeeper check gives the notes 80 of 100, names the line in CLAUDE.md that imports a missing style guide, and says how to fix it; once the file is there, the score is 100" width="100%"></p>

<p align="center"><img src="media/check-audit.gif" alt="In a project without archkeeper, check finds that CLAUDE.md imports a folder; with one file imported instead, no warning is left" width="100%"></p>

## What it checks

With `--verbose` and in the whole report, the code in brackets, such as `MEM-01`, names the check. `INS` checks are about the install, `MEM` checks about your memory files.

**The install**

- Node.js and Claude Code are there and new enough.
- archkeeper's own record, its files and its hooks are there and in order, and each hook passes its self-test.
- The safety guards and the [six fixed rules](guards.md#the-deny-rules) in `.claude/settings.json` are on.
- No file waits for your decision, and `update` has nothing to bring in.
- Tests before done, if the config has them, have [your yes](format-and-tests.md#tests-before-done) in this folder. Until then nothing runs, and a note says so.
- No skill of archkeeper (a skill is the file behind a slash command) has a name that Superpowers or Spec Kit uses too, if you chose that tool.
- `.claude/settings.json` sets nothing that Claude Code ignores there, and each MCP server in `.mcp.json` has its `type`.
- You have no [plugin from before version 0.4](plugin.md#if-your-project-had-its-commands-from-the-plugin), which brings each command a second time. The fix is to update the plugin.
- No settings file of the project has another marketplace under the name `archkeeper`.
- Summaries of long conversations kept the next step of the feature in progress. If some lost it on this computer, a note says how many (`MEM-41`).
- The config names no part that archkeeper no longer has. Such a name does nothing, and a note says so.
- Notes that your own agents keep in `.claude/agent-memory/` or `.claude/agent-memory-local/` stay out of git, unless you [share them on purpose](memory-and-decisions.md#notes-of-your-own-agents). `check` never opens them. It takes only the line `!.claude/agent-memory/` below archkeeper's block as your yes to sharing, not another pattern that does the same.
- No two decisions in `docs/adr/` have the same number, as two branches leave them that each took the next one.
- The notes Claude is sent to are short enough to read: the architecture map, `docs/decisions.md`, `docs/glossary.md`, `docs/mistakes.md` and the memory of each feature in progress. Over 16,000 characters, about 4,000 tokens, `check` leaves a note. Over 100,000 it warns, since one read no longer shows all of the file. Our estimate is four characters a token; Claude Code counts about a third more.

**Your memory files**

- Every `@import` leads to a file, and Claude Code loads it. None leads to a folder, a binary file or a private file.
- `AGENTS.md` reaches Claude, and no instruction file loads late or never.
- No file is so long that it wastes context, and none holds an unresolved git conflict. While none is too long, a one-line note says how much they load.
- The paths, package scripts, script files and `make` or `just` targets they name exist, and an install command fits the project's package manager.
- Claude Code reads the frontmatter of each rule in `.claude/rules/` and loads the rule, and only for the files its `paths:` names.
- No `claudeMdExcludes` pattern leaves out the project's own `CLAUDE.md`.
- No line seems to hold a secret, or characters that no editor shows. `check` never prints what it found.
- Notes on what they say, `MEM-32` to `MEM-37`: a drawn file tree with missing entries, a date that has passed, check scripts no file names, long lines two files share, a "never" rule that no project setting enforces, and a line that is only a platitude. These are hints and can be wrong, so they never change the exit code.

## Errors, warnings and notes

| Group    | Meaning                                                    | Exit code               |
| -------- | ---------------------------------------------------------- | ----------------------- |
| Errors   | Something is broken                                        | 1                       |
| Warnings | Probably a mistake, but it may be on purpose               | 0, or 1 with `--strict` |
| Notes    | Good to know, or something `check` could not fully look at | 0                       |

- In a terminal they are marked `wrong`, `look` and `note`.
- `(local)` after a finding, shown like the codes, means that it is about your machine, or about a file only you have.
- After you upgrade archkeeper, you may see warnings until you run `npx archkeeper update`.
- You can't silence a single finding yet.

## The score

Your memory files get a score from 0 to 100. The whole report ends with it, and with what to fix first:

```text
Found 1 error, 0 warnings, 2 notes. Memory files score 80 of 100; fix CLAUDE.md:16 first for 100.
```

The score starts at 100. Each problem `check` finds lowers it, by a share of the points that are left:

| Problem                                                                         | Takes       |
| ------------------------------------------------------------------------------- | ----------- |
| An error                                                                        | a fifth     |
| A likely secret, an import of a private file, or hidden characters              | a fifth     |
| A file Claude never gets, or one whose imports are cut off                      | a fifth     |
| Any other warning about a memory file                                           | a twentieth |
| A note, a finding marked `(local)`, or anything about what archkeeper installed | nothing     |

- The size of the map, the decisions and the other notes never lowers it.
- You don't need archkeeper's own files for a score of 100.
- Files that git ignores do not count, so teammates get the same score.
- There is no score where no shared memory file loads at launch, such as with only a nested `CLAUDE.md` or rules for some paths.
- Fixing a problem can lower the score, when it lets `check` read text it could not read before.
- The score never changes the exit code.
- If `check` could not read a part, it says that the score may be too high, and the badge says "(partial)" and is never green.

To show the score in a README, copy what this prints:

```bash
npx archkeeper check --badge
```

It prints one line of Markdown and writes no file. `check` makes no network call for it. The image comes from shields.io when someone opens your README, and it does not update itself: run the command again after a change.

## Fix what it finds

`check` itself never changes a file. Claude Code can draft the fixes, and you decide on each one:

1. Type `/fix` in Claude Code. It explains each finding in your memory files, asks you where it is a matter of judgement, and drafts the smallest change.
2. Run `npx archkeeper fix` in your own terminal. It shows each draft as a diff and asks. "No" is preselected.

After your last answer, everything you said yes to is written in one go, after a backup. To take that back:

```bash
npx archkeeper fix --undo
```

It shows what would go back, asks once, and leaves a file alone that changed since. It knows only the last run.

- **What a fix can change:** your own text in `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, rules in `.claude/rules/`, and the `.md` files they import. Never archkeeper's blocks, a settings file or a skill.
- **What stays with you:** a likely secret and hidden characters. Take those out by hand, and replace the secret where it was issued.
- **Who can say yes:** you, in your own terminal. Without a terminal, in CI or in Claude Code's shell, `fix` only shows the diffs, and an agent gains nothing through it that it could not do with its own edit tool.
- **Read the diff before you say yes.** `fix` cannot judge what a sentence means, and nothing in archkeeper stops an agent from editing a memory file with its own tools.
- **Exit codes:** 0 when done or when no draft waits, 2 when a draft was dropped or a file left alone, 1 when you quit or nobody could be asked.

Drafts and backups stay in `.archkeeper/local/`, which git ignores. To get a file back by hand, look up its `blob` in the `manifest.json` of the backup folder that `fix` named, and print the old text with `gunzip -c < <backup folder>/<blob>`.

## See whether Claude Code calls the hooks

`check` proves that the hooks are there and work. Whether the Claude Code on your computer really calls them, it finds out only when you ask:

```bash
npx archkeeper check --live
```

It starts your Claude Code once, in a made-up project in the temporary folder, and says what happened with the hooks that run at the start of a session: that Claude Code called them and how long they took, that they failed and with which words, or that it did not call them. The last two are errors. Where a settings file of the project switches the hooks off, it names the file.

- **It costs nothing.** Claude Code runs the hooks of a start and ends, so no conversation begins. You need not be signed in.
- **It tries only the hooks that run at the start.** The others, the guards among them, Claude Code calls only while it works. The report lists them as `not tried`.
- **Of your project only one setting goes there:** `disableAllHooks`, if you set it. Everything else there is archkeeper's own hooks, and only those that are unchanged. The folder is deleted afterwards.
- **Your own hooks run there too,** those for `SessionStart`, `SessionEnd` and `Setup` in your personal settings and plugins. An ordinary start leaves the `Setup` ones out, and they may install something, so look at them first if you have any.
- If Claude Code does not end within 30 seconds, or is too old for this, a note says that it stays open.

## In CI

```bash
npx archkeeper check --strict
```

`--strict` makes warnings exit 1 too. `--json` prints the result as one line of JSON, which `schema/report.schema.json` in the package describes. Its `mode` is `install` when `check` looked at an install, and `audit` when it looked only at the memory files of a project without one. `check` also exits 1 when it cannot run, such as in a project that lost `.archkeeper/config.json` and `.archkeeper/lock.json` but still has a folder of archkeeper; the message then goes to stderr.

## For a team

One person sets the project up and commits the files. The others pull them, and need only Node.js and Claude Code. On a build server, run these two lines after the checkout:

```bash
npx archkeeper check --strict
npx archkeeper update --check
```

- **What they find:** the first fails on errors and warnings in the setup and the memory files, the second when `update` has something to change or a file waits for a decision. Neither changes a file.
- **After a new release of archkeeper both fail** until someone runs `npx archkeeper update` and commits the result. To choose the day yourself, write `npx archkeeper@<version>` in both lines, with the version that set the project up, and change it with each update.
- **What a build server cannot see:** that someone switched hooks off in their own settings. `check` warns that person on their own computer, and tells nobody else.
- **When git leaves a conflict in `.archkeeper/lock.json`,** resolve the other files first, then run `npx archkeeper update`. It rebuilds that file from both sides.

## What it reads and runs

- It makes no network calls.
- It looks for memory files in your project and in the folders above it, up to the root of the git repository. It never reads your own settings and memory files in `~/.claude`, nor memory files directly in your home folder or above it.
- Where the project has archkeeper's skills, it reads Claude Code's own list of installed plugins, `~/.claude/plugins/installed_plugins.json`, only to see whether archkeeper's plugin is in it, and in which scope and version. A list it cannot read counts as "not installed", and a plugin you installed for all your projects counts even while it is off.
- It never opens a file whose name suggests secrets, such as `.env` or `id_rsa`.
- It may run `git`, `node --version`, `claude --version` and the self-test of each of archkeeper's hooks. It does not run a hook that differs from archkeeper's, nor one that needs `git` where `git` takes over a second to start, and says so. Only with [`--live`](#see-whether-claude-code-calls-the-hooks) does it start Claude Code itself.

## Known limits

- It reads imports the way one version of Claude Code does, which the whole report names. Another version may read them differently.
- It checks the patterns of `claudeMdExcludes` only against your own `CLAUDE.md` files, so a finding may be about another file you left out.
- It understands phrases such as "this file was deleted" only in English. In other languages it may warn about a path that you say is gone.
