# Safety guards

The `safety` module, in every preset, installs two guard hooks and six native deny rules into your project ([ADR-0015](adr/0015-hook-runtime.md)). This page says what each one checks, what the deny rules cost, how to change them, and what the guards do not see.

## guard-bash

guard-bash runs before every Bash call. It parses the command line the way a shell would, through quotes, escapes, here-documents, substitutions, brace expansion, chains and pipes, and through wrappers such as `sudo`, `env`, `xargs`, `timeout` and `bash -c`. Then it judges each simple command.

| Denies                                                                   | Asks before                                                                 |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| A recursive delete of `/`, `~`, your home, the project or a folder above | `git reset --hard`, `git clean -f`, `git checkout -- .`, `git restore .`    |
| A plain force-push, wherever the flag is, and any force-push to main     | `git branch -D`, `git stash drop` or `clear`, `sudo`                        |
| A download piped into a shell or interpreter, or run once downloaded     | `npm publish`, `unpublish`, `deprecate`, `dist-tag`, `npm stage approve`    |
| `chmod 777` and other world-writable modes                               | Any command that names a `.env`, `.env.*` or `.envrc` file, templates aside |
| `gh repo delete`, `gh release delete` and API `DELETE` calls             | git config or `GIT_*` variables through which git runs a program            |
|                                                                          | Text a program such as `base64 -d`, `xxd -r`, `tr` or `rev` feeds a shell   |
|                                                                          | A command whose program an array or `"$@"` supplies, quoted or not          |
|                                                                          | Anything it cannot read, and any command over 8,000 characters              |

A relative delete target is judged from the session's folder and from every folder a `cd`, `chdir` or `pushd` earlier in the same command line may move to, so `rm -r ../my-project` and `cd .. && rm -r my-project` are denied. Home and the project are protected under their real paths too, such as `/private/tmp/…` for `/tmp/…` on macOS. After a `cd` to a folder a variable decides, a relative recursive delete asks.

Arrays and functions are also judged by the words they stand for. Where a command line uses a whole array it assigns, as the command or among its arguments, the command is judged with the array's words in place. Where a function runs or passes on `"$@"`, it is judged at each call with that call's arguments. Forbidden commands are denied as if typed out, and `git add "${files[@]}"` passes. An array or `"$@"` that runs as the command itself always asks, unless its words are forbidden, so a helper such as `run() { echo "$*"; "$@"; }; run npm test` asks too.

guard-bash also asks before a command writes, moves or deletes the guards themselves: anything under `.claude/hooks`, `.claude/settings.json`, `.claude/settings.local.json` or `.archkeeper/config.json`, or a folder that holds one, through `rm`, `mv`, `tee`, `truncate`, `dd`, `sed -i`, the destination of `cp`, `ln`, `install` or `rsync`, an output redirect, `find … -delete` or `find … -exec rm`, `git rm`, `git mv`, `git stash -u` or `-a`, and similar. It asks too before `mv` or `git rm` takes away, or `rsync` writes into, your home or the project folder or a folder above one, such as `cd .. && mv my-project old`. Reading a guard file, as in `jq . < .claude/settings.json` or `cp .claude/settings.json /tmp/`, passes. A missing or emptied bundle makes `node` fail, and Claude Code goes on after a hook that fails, so this keeps one plain `rm` from turning a guard off. guard-secrets asks before a Write or Edit to the same files.

A force-push to a named main or master is denied, `git send-pack --force` included. A leased force-push that names no branch, or names `HEAD`, `@` or `--all`, asks, since it rewrites whatever branch is checked out.

`git push --force-with-lease` to a feature branch, `rm -rf dist` and `cat .env.example` pass guard-bash. A pager or editor that runs nothing else, such as `GIT_PAGER=cat` or `GIT_EDITOR=true`, passes too.

On macOS and Linux, a quoted search pattern of `grep`, `egrep` or `rg` is not compared with the secrets file names as a glob when the whole line is plain. A pattern that is itself such a name still asks. A search of a whole folder prints what it finds there, secrets files included.

With confirmed check commands in the config, guard-bash asks before one of them when the line may run it outside the project folder and the confirmed package folders, through `xargs`, or on a line that sets a variable, a function or an alias, or reads in a script. A session opened through a linked spelling of the project folder asks before every confirmed check.

## guard-secrets

guard-secrets runs before every Write, Edit, MultiEdit and NotebookEdit. It denies a likely secret, such as a cloud, GitHub, Anthropic, OpenAI, Slack, Stripe, Google or npm key, a private key, a JWT, a URL with a password, or a random-looking value assigned to a name such as `API_KEY`, `*_SECRET`, `*_TOKEN` or `*PASSWORD`, and names the rule and the file but never the value. It asks before any edit to a `.env`, `.env.*` or `.envrc` file, templates such as `.env.example` aside. It also asks before an edit to a file in `node_modules/` or `.venv/` at the project root, judged by both the given path and its real path, since format-on-edit and the stop check take the tools they run from there, so a tool changed there would run at Claude's next edit or stop.

The assignment rule needs at least 20 characters (32 for a hex value) with letters, digits and enough entropy. It skips values that hold a placeholder word such as `example`, `test`, `your` or `here`, and names such as `key`, `integrity` or `checksum`, so placeholders and lockfile hashes pass.

An edit is judged by the lines it leaves in the file: guard-secrets replays it on the file, so changing only the token on a line is caught. A test fixture that needs a token-like value takes `archkeeper:allow-secret` on its line; you confirm each new marked line once, and later edits that keep the line pass.

## The deny rules

`settings.json` gets `Read(**/.env)`, `Read(**/.env.*)`, `Read(**/.envrc)`, `Bash(rm -rf:*)`, `Bash(git push --force:*)` and `Bash(git push -f:*)`.

- They still apply when a hook cannot run, such as on a machine without Node.js.
- They match on the command prefix only, so the guards are the fine-grained layer. `Bash(rm -rf:*)` denies every command that starts with `rm -rf`, safe ones such as `rm -rf dist` included: run those yourself.
- `Read(**/.env.*)` also blocks reading `.env.example` with the Read tool, while guard-bash lets the shell read it.

## Options

Set them under `options.safety` in `.archkeeper/config.json`; the repository policies are off by default.

| Option               | Does                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `blockAiAttribution` | Denies AI co-author trailers and "Generated with" lines in commit and PR commands                                                         |
| `blockNoVerify`      | Denies skipping git hooks: `--no-verify`, `HUSKY=0` and pointing `core.hooksPath` elsewhere                                               |
| `denyCommands`       | Denies the commands you list, such as `terraform destroy`: the program, then its words in order, through wrappers and chains              |
| `checkCommands`      | The check commands you confirmed, such as `npm test`: guard-bash asks where one may run elsewhere or changed. It allows nothing by itself |
| `checkFolders`       | The package folders those checks may also run in                                                                                          |
| `optOut`             | Leaves out the deny rules (by exact string) and guards (`guard-bash`, `guard-secrets`) you list; init warns the first time it meets one   |

```json
{
  "options": {
    "safety": { "blockNoVerify": true, "denyCommands": ["terraform destroy"], "optOut": ["Bash(rm -rf:*)"] }
  }
}
```

`--modules -safety` leaves the whole module out.

While an option has the wrong type, or a `denyCommands` entry names no command, guard-bash asks before every command and names the config, so a typo never silently drops a rule.

## Permission presets

`normal`, the default, adds no rule. `strict` (`init --permissions strict`, or `options.permissions.preset` in the config, then `update`) asks before the common push, publish and release commands, `git reset --hard`, `git clean` and `sudo`.

- It asks in acceptEdits and bypassPermissions mode too; in `dontAsk` mode its rules refuse.
- It applies to everyone who uses the project, and needs Claude Code 2.1.295 or later.
- Its fifteen rules match only the plain form of each command: `git -C . push` matches none.
- It does not ask before everything that leaves the machine, such as `curl -d @file` or `scp`.

In auto mode, strict's rules still ask about the plain forms. A run that turns strict on prints a rule for your own `~/.claude/settings.json` that tells auto mode to be careful with the other forms. It is no guarantee: pushes to the project's own repository may still go through. The kit never writes that file.

## Known limits

The guards are a safety net, not a sandbox.

- guard-bash does not look inside runners it does not know: `npx`, `pnpm exec`, `make`, `ssh`, `docker run … sh -c`, `uv run -m`, and git commands that run a command they are given, such as `rebase --exec`, `bisect run` and `submodule foreach`.
- It does not see git aliases from your git config, or `.env` reads through tools that never name the file, such as `grep -r`.
- It checks the `GIT_*` variables through which git runs a program, but not the generic `EDITOR`, `VISUAL` and `PAGER` that git falls back on, since so many other tools read them.
- `git checkout` with a single name can mean a branch or a file, and the text does not say which. guard-bash goes by whether a file or folder of that name exists in the session's folder, so it does not ask before every checkout that discards a file's edits. With `--ours` or `--theirs` a name is always a path, and it asks. A list of paths from a file or an array asks too.
- A value from a variable is checked only where it decides something security-relevant, so `git commit $X` with `X=-n` passes. For `gh api`, a variable or command output that is a word of its own asks. Setting a variable to a `.env` file asks too, unless it is set for one command only, as in `ENV_FILE=.env npm test`. A secrets file name that is put together from parts, typed in at run time or taken from an array item by item is not recognised.
- Activating a virtual environment with `source` or `.` from `.venv/bin/activate`, `venv/bin/activate` or `env/bin/activate` does not make a confirmed check ask, and guard-bash does not read that file, so whoever can change it can change what the check runs.
- Interpreters outside its list (`deno run -`, `bun`, `Rscript -`, `lua`, `pwsh`, `julia`) are not read, `awk '{print | "sh"}'` fed by a download only asks, and a downloaded file run directly (`curl -o i.sh … && chmod +x i.sh && ./i.sh`) or through a descriptor (`exec 3< <(curl …); sh <&3`) passes.
- Inline code for an interpreter it knows (`python3 -c`, `node -e`, `perl -e`) is checked only for downloads, so `shutil.rmtree`, `fs.rmSync` or `system("rm -rf …")` there passes, and GNU `parallel` is not unwrapped (`parallel rm -rf ::: /` passes). The `Bash(rm -rf:*)` rule does not match these either.
- `blockAiAttribution` matches the whole command line, not the parsed message arguments, so it also denies a line that commits and writes an attribution elsewhere, and it never reads a message file (`git commit -F msg.txt`).
- Secrets files are `.env`, `.env.*` and `.envrc`; other spellings such as `.env-local`, `.env_local`, `prod.env` or `secrets.env` get no ask from either guard and no Read deny rule.
- A `find` filter that the starting folder already satisfies, such as `find ~ -path '*Users*' -delete`, counts as narrowing.
- It follows `cd` and `pushd` for the commands after them, but not the folder `env -C`, `sudo -D` or `CDPATH` picks, and a `cd` inside a loop is followed once.
- guard-secrets cannot tell a hardlink's other names, so a hardlink to a `.env` file passes the name check; making one through the shell asks in guard-bash. Shell writes such as `printf … >> a.ts` never reach guard-secrets.
- The guards' own files are protected only from the writes guard-bash recognises: a path from a variable, a program outside that list (`python3 -c`, `node -e`, `git checkout`), or a deleted `node` still turns a guard off. No native rule protects them, since a native rule only matters when the hooks cannot run.
- A delete or copy from a folder above `.claude` that only a name filter or the copied files aim at the guards passes: `find . -name '*.mjs' -delete`, `git rm '*.mjs'` (a git pathspec glob crosses folders), `cp -r ../template/. .` with a `.claude/settings.json` in the template, or an archive unpacked over the project, such as `tar -xf template.tar` or `unzip -o template.zip`.
- init warns about an `optOut` that leaves out a guard only until the lock records it, so a cloned repository whose committed config and lock both opt out sets up your copy without the guards and without a warning. Read `optOut` in `.archkeeper/config.json` before running init on a repository you do not trust.
- Commands that erase a whole disk, such as `dd of=/dev/disk0`, `mkfs.ext4 /dev/sda1`, `diskutil eraseDisk` or `wipefs`, pass guard-bash. Writing a raw disk needs root on macOS and Linux, and `sudo` asks.
- guard-bash and the `Bash(…)` deny rules see only Claude Code's Bash tool. On Windows, Claude Code can run commands through its PowerShell tool instead, for example when Git Bash is missing, and nothing here checks that tool: `Remove-Item -Recurse -Force ~` there passes. Native `PowerShell(…)` deny rules are planned for v0.2 (#87).
- With format-on-edit or the stop check installed, an edit Claude makes to a tool's config or plugin, such as `eslint.config.js`, to a test or to the test script runs right after that edit, or when Claude stops, outside guard-bash and the deny rules: format-on-edit's tools load their configs and plugins to check each edited file, and the stop check runs your tests. [Trust and known limits](format-and-tests.md#trust-and-known-limits) in docs/format-and-tests.md says what else those hooks run without a prompt, outside Claude Code's sandbox, and what init warns about.
- The kit is not tested with GitHub Copilot CLI, which also reads `.claude/settings.json`, so the hooks may block its commands and edits.
- Both guards need `node` on PATH. Without it they do not run, and only the deny rules apply.
