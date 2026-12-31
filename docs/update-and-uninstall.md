# Update and uninstall

This page says what `init`, `update` and `uninstall` do with files you changed, and how a team moves to a new version. "The kit" is what archkeeper installs. To look first, add `--dry-run` to any of the three commands: it shows what would change and writes nothing.

## Files you already have

archkeeper writes only its own marked blocks and settings entries, and leaves every line you wrote as it is. Where `init` would have to replace a file of yours, it writes its version beside yours instead. The plan marks such a file `yours stays`. The second file is called a sidecar, and its name ends in `.archkeeper-new`.

If your project already has hooks of its own, they stay and run beside archkeeper's. `init` warns you, naming each event both use and the settings file.

## Update

`npx archkeeper update` brings in a newer kit's fixes and your changes to `.archkeeper/config.json`. Above the plan it lists each module the new version turns on, and how to turn one off. It never overwrites an edit. Where you and the kit both changed a skill or a block, such as one in `AGENTS.md`, it merges the two after a backup.

### When both changed the same lines

`update` then marks a conflict in the file, with your lines, the old ones and the kit's, and exits 2.

The easy way: type `/resolve` in Claude Code. It explains both sides, proposes one result and writes only after your yes.

By hand: keep what you want of each conflict, delete its `<<<<<<<`, `|||||||`, `=======` and `>>>>>>>` lines, and commit the file together with `.archkeeper/lock.json`. You don't need to run `update` again.

With `--conflict rej`, your lines stay as they are and the kit's go to a `.rej` file beside yours. Take what you want from it, then delete it.

`/resolve` in Claude Code settles both kinds with you, a marked conflict and a `.rej` file, and lists each line of yours it would leave out. It does not handle sidecars.

<p align="center"><img src="media/update-merge.gif" alt="archkeeper update marks a conflict in AGENTS.md; with the marker lines deleted, update --check finds nothing to change" width="100%"></p>

### When git left a conflict

A git merge can leave its own conflict in a file with one of the kit's blocks, such as `AGENTS.md`. `update` then names the file and the lines, changes nothing in it and exits 2. Resolve the conflict by hand, since `/resolve` handles only those of `update`, then run `update` again.

### When it cannot merge

`update` keeps yours, writes the kit's version to a sidecar and exits 2. It does so for hook scripts and JSON files, when the base copy it needs is missing or damaged, when a line in your text already reads as a conflict marker, and for a conflict in `.gitignore`, `.gitattributes` or `.prettierignore`.

To finish with a sidecar:

1. Take what you want from it into your file.
2. Delete the sidecar.
3. Run `npx archkeeper update` once more, which records your choice in `.archkeeper/lock.json`.
4. Commit.

Until you have done that, commit the sidecar together with `.archkeeper/lock.json`, so a teammate gets both.

### When the file is your own

You may have a skill of your own with the name of one of the kit's, such as `why`. `update` never merges into it: it writes each new kit version to a sidecar, once, and leaves your file as it is. A file counts as yours while fewer than half of the lines of the kit's version are left in it, so you can take over a step or two. The same goes for a file of the kit's once you have rewritten more than half of it. Headings, the lines between the `---` at the top and lines of fewer than four words don't count.

### When settings.json is a symlink

Where `.claude/settings.json` is a symlink or not a UTF-8 text file, the kit's entries wait in a sidecar. Either replace it with a regular UTF-8 file, delete the sidecar and run `update`, or keep the sidecar.

### In a team

One person runs `npx archkeeper@latest update` and commits the result. After that, `init`, `update` and `uninstall` of an older archkeeper stop in this project, change nothing and ask for the newer one. So everybody uses `npx archkeeper@latest` from then on.

### Put something back

`npx archkeeper update --restore <path>` puts the kit's content back at one path, such as a block you deleted. It makes a backup first and changes nothing else.

## Turn parts on or off

`npx archkeeper modules` lists the parts of your setup, and `modules enable <id>` or `modules disable <id>` turns one on or off. If your archkeeper is newer than the one that set up the project, this brings its other updates along too; the plan shows them before anything is written. `disable` keeps what you changed and the documents you write in, such as decisions and memories.

<p align="center"><img src="media/modules.gif" alt="archkeeper modules lists the parts and which are on; modules disable takes one out, and modules enable brings it back" width="100%"></p>

## Uninstall

`npx archkeeper uninstall` removes everything the kit added that you left as it wrote it. A file it only added blocks or settings to comes back with just your own content and comments, as before `init`, with three small differences:

- A file that ended without a newline keeps the one the kit added.
- An empty file, list or object the kit added to goes with its entries.
- A list you wrote on one line in `settings.json` may come back over several lines.

What you changed stays, and `uninstall` lists it. `--force` removes that too, after a yes from you, but never [a file of your own](#when-the-file-is-your-own). Use it on the first run: `uninstall` also deletes the kit's own record, so a later run can't tell what the kit wrote.

A hook of your own in the same group as one of the kit's in `.claude/settings.json` stays, with `--force` too. It is better off in a group of its own, since `update` leaves a group that holds both as it is.

The kit's `.gitignore` block stays, even with `--force`, while a file it ignores is there, such as `CLAUDE.local.md` or `.claude/settings.local.json`, so that file never shows in `git status`. Delete the block once you ignore the file elsewhere.

Notes that your own agents wrote in `.claude/agent-memory/` or `.claude/agent-memory-local/` stay too, and `uninstall` says so. If the block goes, `git status` shows them.

If you installed archkeeper's Claude Code plugin, it stays too. `uninstall` prints the command that removes it.

A backup of every file it touched, your `.archkeeper/config.json` included, stays in `.archkeeper/local/backup/`. That folder holds the three newest backups, whichever command made them; each new one removes the oldest. Copy one elsewhere if you want to keep it.

## Exit codes and CI

With `--yes`, `init`, `update` and `uninstall` ask no questions. Without a terminal, none of them waits for input.

| Command          | 0                                | 1                                         | 2                                                    |
| ---------------- | -------------------------------- | ----------------------------------------- | ---------------------------------------------------- |
| `init`           | Done, or nothing to change       | An error, or you cancelled                | A sidecar waits for your review                      |
| `update`         | Done, or nothing to change       | An error, or you cancelled                | A sidecar, a conflict or a `.rej` file waits for you |
| `update --check` | The project is current           | There is something to update, or an error | Nothing to update, but one of these waits            |
| `uninstall`      | Everything the kit added is gone | An error, or you cancelled                | It kept something, which it lists                    |

With `--dry-run`, each command writes nothing and exits 0 unless there is an error; `update --check --dry-run` keeps the codes of `--check`. `--verbose` lists every file; with both, `init` and `update` also print the new files and the kit's own.

`update --check` writes nothing, so a CI job can run it to keep a project current:

```bash
npx archkeeper update --check
```

Add `--json` to get the result as one line of JSON. It starts with `reportVersion`, now 2, which goes up when the format changes.
