# Doctor

`npx archkeeper doctor` checks two things: what archkeeper installed, and the memory files Claude Code loads, such as `CLAUDE.md` and `AGENTS.md`. It changes nothing. Each finding says where the problem is, why it matters and one thing to try:

```text
Errors:
CLAUDE.md:16: @docs/style-guide.md names a file that does not exist, so Claude Code loads nothing for this import. (MEM-01)
Why: an import is looked up from the folder of the file that holds it, and a missing one is skipped without a message.
Try: correct the path, or delete the line.
```

It works in any project, set up with `init` or not. The memory files get the same checks and the same score in both. The checks of the install run only where there is one. "The kit" is what archkeeper installs.

## What it checks

The code in brackets, such as `MEM-01`, names the check. `INS` checks are about the install, `MEM` checks about your memory files.

**The install**

- Node.js and Claude Code are there and new enough.
- The kit's own record, its files and its hooks are there and in order, and each hook passes its self-test.
- The safety guards and deny rules are on.
- No sidecar waits for your review, and `update` has nothing to bring in.
- `.claude/settings.json` sets nothing that Claude Code ignores there, and each MCP server in `.mcp.json` has its `type`.

**Your memory files**

- Every `@import` leads to a file, and Claude Code loads it.
- `AGENTS.md` reaches Claude.
- No file is so long that it wastes context, and none holds an unresolved git conflict.
- The paths, package scripts, script files and `make` or `just` targets they name exist, and an install command fits the project's package manager.
- Each rule in `.claude/rules/` loads, and only for the files its `paths:` names.
- No line seems to hold a secret, or characters that no editor shows.
- Notes on the text itself, such as a file tree that is out of date, a term that has ended, or a "never" rule that no setting enforces.

## Errors, warnings and notes

| Group    | Meaning                                                 | Exit code           |
| -------- | ------------------------------------------------------- | ------------------- |
| Errors   | Something is broken                                     | 1                   |
| Warnings | Probably a mistake, but it may be on purpose            | 0, or 1 with strict |
| Notes    | Good to know, or something doctor could not fully check | 0                   |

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

## In CI

```bash
npx archkeeper doctor --strict
```

`--strict` makes warnings exit 1 too. `--json` prints the result as one line of JSON, which `schema/report.schema.json` in the package describes. doctor also exits 1 when it cannot run, such as where an install lost both its config and its lock; the message then goes to stderr.

## What it reads and runs

- It makes no network calls.
- It looks for memory files in your project and in the folders above it, up to the root of the git repository. It never reads your own settings and memory files in `~/.claude`, nor memory files directly in your home folder or above it.
- It never opens a file whose name suggests secrets, such as `.env` or `id_rsa`.
- It may run `git`, `node --version`, `claude --version` and the self-test of each kit hook. It does not run a hook that differs from the kit's.

## Known limits

- It reads imports the way one version of Claude Code does, and prints that version. Another version may read them differently.
- It checks the patterns of `claudeMdExcludes` only against your own `CLAUDE.md` files, so a finding may be about another file you left out.
- It understands phrases such as "this file was deleted" only in English. In other languages it may warn about a path that you say is gone.
