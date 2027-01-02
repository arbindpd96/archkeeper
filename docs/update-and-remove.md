# Update and remove

This page says what `setup`, `update` and `remove` do with files you changed, and how a team moves to a new version. To look first, add `--dry-run` to any of the three commands: it shows what would change and writes nothing.

## Files you already have

archkeeper writes only its own marked blocks and settings entries, and leaves every line you wrote as it is. Where `setup` would have to replace a file of yours, yours stays, and archkeeper puts its version next to it. That second file waits for your decision, and its name ends in `.archkeeper-new`.

If your project already has hooks of its own, they stay and run beside archkeeper's. `setup` says so in its plan, naming each event both use and the settings file.

If Claude already reads 4,000 tokens or more of your own rules at every start, the plan says so once, with what archkeeper adds and what the size `small` would add.

## Update

`npx archkeeper update` brings in the fixes of a newer version and your changes to `.archkeeper/config.json`. In a terminal it first says what is new for you, in at most three lines. It names each part the new version turns on, which you can [turn off](#turn-parts-on-or-off) again. It never overwrites an edit. Where you and the new version both changed a skill (the file behind a slash command) or a block, such as one in `AGENTS.md`, it merges the two after a backup.

### When both changed the same lines

`update` then marks a conflict in the file, with your lines, the old ones and the new ones, and exits 2.

The easy way: type `/resolve` in Claude Code. It explains both sides, proposes one result, lists each line of yours it would leave out, and writes only after your yes. It settles the `.rej` files below too, but not files that end in `.archkeeper-new`.

By hand: keep what you want of each conflict, delete its `<<<<<<<`, `|||||||`, `=======` and `>>>>>>>` lines, and commit the file together with `.archkeeper/lock.json`. You don't need to run `update` again.

With `--conflict rej`, your lines stay as they are and archkeeper's go to a `.rej` file beside yours. Take what you want from it, then delete it.

<p align="center"><img src="media/update-merge.gif" alt="archkeeper update marks a conflict in AGENTS.md; with the marker lines deleted, update --check finds nothing to change" width="100%"></p>

### When git left a conflict

A git merge can leave its own conflict in a file with one of archkeeper's blocks, such as `AGENTS.md`. `update` then names the file and the lines, changes nothing in it and exits 2. Resolve the conflict by hand, since `/resolve` handles only those of `update`, then run `update` again.

### When it cannot merge

`update` keeps your file, puts the new version next to it with the ending `.archkeeper-new`, and exits 2. It does so for hook scripts and JSON files, when the base copy it needs is missing or damaged, when a line in your text already reads as a conflict marker, and for a conflict in `.gitignore`, `.gitattributes` or `.prettierignore`.

To settle a file that waits for your decision:

1. Take what you want from the `.archkeeper-new` file into yours.
2. Delete the `.archkeeper-new` file.
3. Run `npx archkeeper update` once more, which records your choice in `.archkeeper/lock.json`.
4. Commit.

Until you have done that, commit the `.archkeeper-new` file together with `.archkeeper/lock.json`, so a teammate gets both.

### When the file is your own

You may have a skill of your own with the name of one of archkeeper's, such as `why`. `update` never merges into it: it puts each new version next to yours, once, and leaves your file as it is. A file counts as yours while fewer than half of the lines of archkeeper's version are left in it, so you can take over a step or two. The same goes for a file of archkeeper's once you have rewritten more than half of it. Headings, the lines between the `---` at the top and lines of fewer than four words don't count.

### The shorter names of 0.4.0

The first `update` to 0.4.0 renames five commands: `/new-feature` is `/start`, `/handoff` is `/save`, `/adr` is `/decide`, `/update-map` is `/map` and `/doctor-fix` is `/fix`.

- One you changed stays and keeps working under its old name, and the new one comes beside it.
- One you deleted does not come back.
- Where a page that is yours, such as `docs/architecture.md`, still names a command that is gone, `update` says once what to write there.
- If your project has a command of its own with one of the new names, yours stays, and archkeeper's keeps its old name there: beside your `/start` it is `/new-feature`. This holds for a new setup too. `setup` and `update` say so, every text archkeeper writes names the command that is there, and `check` reports it. If the old name is taken as well, archkeeper leaves its command out. Its texts then name the short one, which is your own command. Rename yours and run `update` to get archkeeper's.

In the terminal, `init`, `doctor`, `uninstall`, `inspect`, `modules` and `tokens` keep working.

If you installed the plugin, update it after the project: `check` prints the two commands.

### When settings.json is a symlink

Where `.claude/settings.json` is a symlink or not a UTF-8 text file, archkeeper's entries wait in a file next to it that ends in `.archkeeper-new`. Either replace the settings with a regular UTF-8 file, delete the waiting file and run `update`, or keep the waiting file.

### In a team

One person runs `npx archkeeper@latest update` and commits the result. After that, `setup`, `update` and `remove` of an older archkeeper stop in this project, change nothing and ask for the newer one. So everybody uses `npx archkeeper@latest` from then on.

If a teammate types `setup` or `check` and reads "unknown command", their own archkeeper is older than 0.4.0. `npx archkeeper@latest` mends it.

### Put something back

`npx archkeeper update --restore <path>` puts archkeeper's content back at one path, such as a block you deleted. It makes a backup first and changes nothing else.

## Turn parts on or off

`npx archkeeper parts` lists the parts of your setup, and `parts on <part>` or `parts off <part>` turns one on or off. In a terminal, the rules for other languages and frameworks that are off share one row; `--verbose` names each. If your archkeeper is newer than the one that set up the project, this brings its other updates along too; the plan shows them before anything is written. `off` keeps what you changed and the documents you write in, such as decisions and memories. An `.archkeeper-new` file of that part goes too, unless you edited it.

Where a plan takes out a guard or a rule that protects your project, the question starts at No. This holds for `update` too. Before the question of `parts off safety`, you also read that nothing stops dangerous commands or leaked passwords then.

<p align="center"><img src="media/parts.gif" alt="archkeeper parts lists the parts and which are on; parts off takes one out, and parts on brings it back" width="100%"></p>

## Remove

`npx archkeeper remove` takes out everything archkeeper added that you left as it wrote it. A file it only added blocks or settings to comes back with just your own content and comments, as before the setup, with three small differences:

- A file that ended without a newline keeps the one archkeeper added.
- An empty file, list or object archkeeper added to goes with its entries.
- A list you wrote on one line in `settings.json` may come back over several lines.

The question under the plan starts at No.

What you changed stays, and `remove` names it; where that is a lot, `--verbose` lists it all. `--force` removes that too, after a yes from you, but never [a file of your own](#when-the-file-is-your-own) or a document you write in, such as the map, the decisions and the memories. Use it on the first run: `remove` also deletes archkeeper's own record, so a later run can't tell what archkeeper wrote.

A hook of your own in the same group as one of archkeeper's in `.claude/settings.json` stays, with `--force` too. It is better off in a group of its own, since `update` leaves a group that holds both as it is.

archkeeper's `.gitignore` block stays, even with `--force`, while a file it ignores is there, such as `CLAUDE.local.md` or `.claude/settings.local.json`, so that file never shows in `git status`. Delete the block once you ignore the file elsewhere.

Notes that your own agents wrote in `.claude/agent-memory/` or `.claude/agent-memory-local/` stay too, and `remove` says so. If the block goes, `git status` shows them.

If you installed archkeeper's Claude Code plugin, it stays too. `remove` prints the command that takes it out.

A backup of every file it touched, your `.archkeeper/config.json` included, stays in `.archkeeper/local/backup/`. That folder holds the three newest backups, whichever command made them; each new one removes the oldest. Copy one elsewhere if you want to keep it.

## Exit codes and CI

With `--yes`, `setup`, `update` and `remove` ask no questions and still show their plan. Without a terminal, none of them waits for input.

| Command          | 0                                   | 1                                         | 2                                                                       |
| ---------------- | ----------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| `setup`          | Done, or nothing to change          | An error, or you cancelled                | A file waits for your decision                                          |
| `update`         | Done, or nothing to change          | An error, or you cancelled                | A file waits for your decision, or there is a conflict or a `.rej` file |
| `update --check` | The project is current              | There is something to update, or an error | Nothing to update, but one of these waits                               |
| `remove`         | Everything archkeeper added is gone | An error, or you cancelled                | It kept something, which it lists                                       |

With `--dry-run`, each command writes nothing and exits 0 unless there is an error; `update --check --dry-run` keeps the codes of `--check`. `--verbose` lists every file; with both, `setup` and `update` also print the new files and archkeeper's own.

The options `--skills`, `--offer-plugin` and `--no-offer-plugin` went with 0.4.0: a run that passes one exits 1 and writes nothing.

`update --check` writes nothing, so a CI job can run it to keep a project current:

```bash
npx archkeeper update --check
```

Add `--json` to get the result as one line of JSON. It starts with `reportVersion`, now 2, which goes up when the format changes.
