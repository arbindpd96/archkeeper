# Update and uninstall

This page says what `init`, `update` and `uninstall` do with files you changed, and what their exit codes mean. "The kit" is what archkeeper installs. Add `--dry-run` to any of the three commands to see what would change in the files you have without writing anything, or `--verbose` to list every file. With both, `init` and `update` print the new files and the kit's own too.

## Files you already have

archkeeper writes only its own marked blocks and settings entries, and leaves every line you wrote as it is. When it would have to replace a file you changed, it writes its version beside yours instead. That second file is called a sidecar, and its name ends in `.archkeeper-new`.

If your project already has hooks of its own, they stay and run beside archkeeper's. `init` warns you, naming each event both use and the settings file.

## Update

`npx archkeeper update` brings in a newer kit's fixes and your changes to `.archkeeper/config.json`. It never overwrites an edit: where you changed a kit file or block, it keeps yours, writes the kit's version to a sidecar and exits 2.

To finish with a sidecar:

1. Take what you want from it into your file.
2. Delete the sidecar.
3. Run `npx archkeeper update` once more, which records your choice in `.archkeeper/lock.json`.
4. Commit.

Until you have done that, commit the sidecar together with `.archkeeper/lock.json`, so a teammate gets both.

### When settings.json is a symlink

Where `.claude/settings.json` is a symlink or not a UTF-8 text file, the kit's entries wait in a sidecar. Either replace it with a regular UTF-8 file, delete the sidecar and run `update`, or keep the sidecar.

### Put something back

`npx archkeeper update --restore <path>` puts the kit's content back at one path, such as a block you deleted. It makes a backup first and changes nothing else.

## Uninstall

`npx archkeeper uninstall` removes everything the kit added that you left as it wrote it. A file it only added blocks or settings to comes back with just your own content and comments, as before `init`, with two small differences:

- A file that ended without a newline keeps the one the kit added.
- An empty file, list or object the kit added to goes with its entries.

What you changed stays, and `uninstall` lists it. `--force` removes that too, after a yes from you. Use it on the first run: `uninstall` also deletes the kit's own record, so a later run can't tell what the kit wrote.

The kit's `.gitignore` block stays, even with `--force`, while a file it ignores is there, such as `CLAUDE.local.md` or `.claude/settings.local.json`, so that file never shows in `git status`. Delete the block once you ignore the file elsewhere.

A backup of every file it touched stays in `.archkeeper/local/backup/`.

## Exit codes and CI

With `--yes`, `init`, `update` and `uninstall` ask no questions. Without a terminal, none of them waits for input.

| Command          | 0                                | 1                                         | 2                                      |
| ---------------- | -------------------------------- | ----------------------------------------- | -------------------------------------- |
| `init`, `update` | Done, or nothing to change       | An error, or you cancelled                | A sidecar waits for your review        |
| `update --check` | The project is current           | There is something to update, or an error | Nothing to update, but a sidecar waits |
| `uninstall`      | Everything the kit added is gone | An error, or you cancelled                | It kept something, which it lists      |

With `--dry-run`, each command writes nothing and exits 0 unless there is an error; `update --check --dry-run` keeps the codes of `--check`.

`update --check` writes nothing, so a CI job can run it to keep a project current:

```bash
npx archkeeper update --check
```

Add `--json` to get the result as one line of JSON. It starts with `reportVersion`, now 1, which goes up when the format changes.
