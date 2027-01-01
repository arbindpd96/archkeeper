# Doctor

`npx archkeeper doctor` checks two things: what archkeeper installed, and the memory files Claude Code loads, such as `CLAUDE.md` and `AGENTS.md`. It changes nothing. Each finding says where the problem is, why it matters and one thing to try:

```text
Errors:
CLAUDE.md:16: @docs/style-guide.md names a file that does not exist, so Claude Code loads nothing for this import. (MEM-01)
Why: an import is looked up from the folder of the file that holds it, and a missing one is skipped without a message.
Try: correct the path, or delete the line.
```

It works in any project, set up with `init` or not. The memory files get the same checks and the same score in both. The checks of the install run only where there is one. "The kit" is what archkeeper installs.

<p align="center"><img src="media/doctor.gif" alt="archkeeper doctor reports that CLAUDE.md imports a style guide that does not exist, with the line and a fix; once the file is there, it finds no errors" width="100%"></p>

<p align="center"><img src="media/doctor-audit.gif" alt="In a project without archkeeper, doctor finds that CLAUDE.md imports a folder; with one file imported instead, no warning is left" width="100%"></p>

## What it checks

The code in brackets, such as `MEM-01`, names the check. `INS` checks are about the install, `MEM` checks about your memory files.

**The install**

- Node.js and Claude Code are there and new enough.
- The kit's own record, its files and its hooks are there and in order, and each hook passes its self-test.
- The safety guards and deny rules are on.
- No sidecar waits for your review, and `update` has nothing to bring in.
- A stop check in the config has [your yes](format-and-tests.md#tests-before-done) in this folder. Until then it runs nothing, and a note says so.
- No skill of the kit has a name that Superpowers or Spec Kit uses too, if you chose that tool.
- `.claude/settings.json` sets nothing that Claude Code ignores there, and each MCP server in `.mcp.json` has its `type`.
- No kit skill is there twice, from the project as `/why` and from the plugin as `/archkeeper:why`.
- No settings file of the project has another marketplace under the kit's name, and an [offer of the plugin](plugin.md#offer-it-to-everyone-on-the-project) is not switched off there.
- Summaries of compacted conversations kept the next step of the active feature. If some lost it on this computer, a note says how many (`MEM-41`).
- Notes that your own agents keep in `.claude/agent-memory/` or `.claude/agent-memory-local/` stay out of git, unless you [share them on purpose](memory-and-decisions.md#notes-of-your-own-agents). doctor never opens them. It takes only the line `!.claude/agent-memory/` below the kit's block as your yes to sharing, not another pattern that does the same.
- The notes Claude is sent to are short enough to read: the architecture map, `docs/decisions.md`, `docs/glossary.md`, `docs/mistakes.md` and the memory of each feature in progress. Over 16,000 characters, about 4,000 tokens, doctor leaves a note. Over 100,000 it warns, since one read no longer shows all of the file.

**Your memory files**

- Every `@import` leads to a file, and Claude Code loads it. None leads to a folder, a binary file or a private file.
- `AGENTS.md` reaches Claude, and no instruction file loads late or never.
- No file is so long that it wastes context, and none holds an unresolved git conflict. While none is too long, a one-line note says how much they load.
- The paths, package scripts, script files and `make` or `just` targets they name exist, and an install command fits the project's package manager.
- Claude Code reads the frontmatter of each rule in `.claude/rules/` and loads the rule, and only for the files its `paths:` names.
- No `claudeMdExcludes` pattern leaves out the project's own `CLAUDE.md`.
- No line seems to hold a secret, or characters that no editor shows. doctor never prints what it found.
- Notes on what they say, `MEM-32` to `MEM-37`: a drawn file tree with missing entries, a date that has passed, check scripts no file names, long lines two files share, a "never" rule that no project setting enforces, and a line that is only a platitude. These are hints and can be wrong, so they never change the exit code.

## Errors, warnings and notes

| Group    | Meaning                                                 | Exit code               |
| -------- | ------------------------------------------------------- | ----------------------- |
| Errors   | Something is broken                                     | 1                       |
| Warnings | Probably a mistake, but it may be on purpose            | 0, or 1 with `--strict` |
| Notes    | Good to know, or something doctor could not fully check | 0                       |

- `(local)` after a finding means that it is about your machine, or about a file only you have.
- After you upgrade archkeeper, you may see warnings until you run `npx archkeeper update`.
- You can't silence a single finding yet.

## The score

The last line gives your memory files a score from 0 to 100, and says what to fix first:

```text
Found 1 error, 0 warnings, 2 notes. Memory files score 80 of 100; fix CLAUDE.md:16 first for 100.
```

The score starts at 100. Each problem doctor finds lowers it, by a share of the points that are left:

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
- Fixing a problem can lower the score, when it lets doctor read text it could not check before.
- The score never changes the exit code.
- If doctor could not check a part, it says that the score may be too high, and the badge says "(partial)" and is never green.

To show the score in a README, copy what this prints:

```bash
npx archkeeper doctor --badge
```

It prints one line of Markdown and writes no file. doctor makes no network call for it. The image comes from shields.io when someone opens your README, and it does not update itself: run the command again after a change.

## Fix what it finds

doctor itself never changes a file. Claude Code can draft the fixes, and you decide on each one. The skill for it comes with `init` or with archkeeper's plugin:

1. Type `/doctor-fix` in Claude Code, or `/archkeeper:doctor-fix` if you have it from the plugin. It explains each finding in your memory files, asks you where it is a matter of judgement, and drafts the smallest change.
2. Run `npx archkeeper fix` in your own terminal. It shows each draft as a diff and asks. "No" is preselected.

After your last answer, everything you said yes to is written in one go, after a backup. To take that back:

```bash
npx archkeeper fix --undo
```

It shows what would go back, asks once, and leaves a file alone that changed since. It knows only the last run.

- **What a fix can change:** your own text in `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, rules in `.claude/rules/`, and the `.md` files they import. Never the kit's blocks, a settings file or a skill.
- **What stays with you:** a likely secret and hidden characters. Take those out by hand, and replace the secret where it was issued.
- **Who can say yes:** you, in your own terminal. Without a terminal, in CI or in Claude Code's shell, `fix` only shows the diffs, and an agent gains nothing through it that it could not do with its own edit tool.
- **Read the diff before you say yes.** `fix` cannot judge what a sentence means, and nothing in archkeeper stops an agent from editing a memory file with its own tools.
- **Exit codes:** 0 when done or when no draft waits, 2 when a draft was dropped or a file left alone, 1 when you quit or nobody could be asked.

Drafts and backups stay in `.archkeeper/local/`, which git ignores. To get a file back by hand, look up its `blob` in the `manifest.json` of the backup folder that `fix` named, and print the old text with `gunzip -c < <backup folder>/<blob>`.

## In CI

```bash
npx archkeeper doctor --strict
```

`--strict` makes warnings exit 1 too. `--json` prints the result as one line of JSON, which `schema/report.schema.json` in the package describes. Its `mode` is `install` when doctor checked an install, and `audit` when it checked only the memory files of a project without one. doctor also exits 1 when it cannot run, such as in a project that lost its config and lock but still has a folder of the kit; the message then goes to stderr.

## What it reads and runs

- It makes no network calls.
- It looks for memory files in your project and in the folders above it, up to the root of the git repository. It never reads your own settings and memory files in `~/.claude`, nor memory files directly in your home folder or above it.
- Where the project has kit skills, or takes them from the plugin, it reads Claude Code's own list of installed plugins, `~/.claude/plugins/installed_plugins.json`, only to see whether archkeeper's plugin is in it, and in which scope and version. A list it cannot read counts as "not installed", and a plugin you turned off counts as installed.
- It never opens a file whose name suggests secrets, such as `.env` or `id_rsa`.
- It may run `git`, `node --version`, `claude --version` and the self-test of each kit hook. It does not run a hook that differs from the kit's.

## Known limits

- It reads imports the way one version of Claude Code does, and prints that version. Another version may read them differently.
- It checks the patterns of `claudeMdExcludes` only against your own `CLAUDE.md` files, so a finding may be about another file you left out.
- It understands phrases such as "this file was deleted" only in English. In other languages it may warn about a path that you say is gone.
