# Safety guards

Two small programs look at what Claude is about to do. **guard-bash** reads each shell command, and **guard-secrets** each file Claude writes. Each lets it pass, asks you, or refuses. Six fixed rules in `.claude/settings.json` work even when the two cannot run. Every size has them, as the part `safety`.

This page says what each one checks, what the fixed rules cost, how to change them, and what the guards do not see.

## guard-bash

guard-bash runs before every shell command Claude starts with its Bash tool:

| Denies                                                                   | Asks before                                                                                   |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| A recursive delete of `/`, `~`, your home, the project or a folder above | `git reset --hard`, `git clean -f`, `git checkout -- .`, `git restore .`                      |
| A plain force-push, wherever the flag is, and any force-push to main     | `git branch -D`, `git stash drop` or `clear`, `sudo`                                          |
| A download piped into a shell or interpreter, or given to one afterwards | `npm publish`, `unpublish`, `deprecate`, `dist-tag`, `npm stage approve`                      |
| `chmod 777` and other world-writable modes                               | Any command that names a `.env`, `.env.*` or `.envrc` file, templates aside                   |
| `gh repo delete`, `gh release delete` and API `DELETE` calls             | git config or `GIT_*` variables through which git runs a program                              |
|                                                                          | [Deleting a database, cloud resources or a container's data](#databases-cloud-and-containers) |
|                                                                          | Text a program such as `base64 -d`, `xxd -r`, `tr` or `rev` feeds a shell                     |
|                                                                          | A command whose program an array or `"$@"` supplies, quoted or not                            |
|                                                                          | Anything it cannot read, and any command over 8,000 characters                                |

`git push --force-with-lease` to a feature branch and `cat .env.example` pass. guard-bash itself has nothing against `rm -rf dist`, but [a deny rule](#the-deny-rules) blocks it: run that one yourself, or [opt out](#options) of the rule.

### Databases, cloud and containers

Git cannot bring this data back, so guard-bash asks before these commands. It never refuses them.

| Programs                                | Asks before                                                                                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `terraform`, `tofu`, `pulumi`, `cdk`    | `destroy`, and `apply -destroy`                                                                                                                                   |
| `kubectl`, `helm`                       | `kubectl delete` of a namespace, `pvc` or `pv`, or with `--all`; `helm uninstall`                                                                                 |
| `docker`, `podman`                      | `system prune`, `volume rm`, `volume prune`, `compose down -v`                                                                                                    |
| `psql`, `mysql`, `mariadb`, `sqlite3`   | `drop database`, `drop schema`, `drop table` or `truncate` in the command; also `dropdb` and `mysqladmin drop`                                                    |
| `redis-cli`                             | `flushall`, `flushdb`                                                                                                                                             |
| `prisma`, `supabase`                    | `prisma migrate reset`, `prisma db push --force-reset`, `supabase db reset`                                                                                       |
| `drizzle-kit`, `typeorm`, `sequelize`   | `drizzle-kit push --force`, `typeorm schema:drop`, `sequelize db:drop`                                                                                            |
| `mix`, `flyway`                         | `mix ecto.drop`, `mix ecto.reset`, `flyway clean`                                                                                                                 |
| `rails`, `rake`, `artisan`, `manage.py` | `db:drop`, `db:reset`, `migrate:fresh`, `db:wipe`, `flush`                                                                                                        |
| `aws`, `gcloud`, `az`                   | An action that starts with `delete`, `destroy`, `purge` or `terminate`; `aws s3 rb`, `aws s3 rm --recursive`, `gcloud storage rm -r`, `gsutil rb`, `gsutil rm -r` |
| `heroku`                                | `apps:destroy`, `pg:reset`                                                                                                                                        |
| `git`                                   | `filter-repo` and `filter-branch`, which rewrite the whole history; `filter-repo --analyze` and `--dry-run` pass                                                  |
| `wsl`                                   | `--unregister`, which deletes a Linux distribution with all its files                                                                                             |
| `cmd`, `powershell`, `pwsh`             | A command in quotes that deletes a folder with all it holds, such as `cmd /c "rmdir /s /q old"`                                                                   |

- The same words count behind `npx`, `pnpm exec`, `bunx`, `bundle exec`, `php` and `python`.
- Commands that look, build or start pass: `terraform plan`, `kubectl get`, `kubectl delete pod`, `docker compose down`, `aws s3 ls`, a `select`. So does any of them with `--help`.
- To refuse one for everybody on the project, add it to [`denyCommands`](#options).

### Details

guard-bash parses the command line the way a shell would, through quotes, escapes, here-documents, substitutions, brace expansion, chains and pipes, and through wrappers such as `sudo`, `env`, `xargs`, `timeout`, `npx`, `cross-env`, `dotenv`, `env-cmd`, `wsl` and `bash -c`. Then it judges each simple command. [ADR-0015](adr/0015-hook-runtime.md) has the reasons.

A relative delete target is judged from the session's folder and from every folder a `cd`, `chdir` or `pushd` earlier in the same command line may move to, so `rm -r ../my-project` and `cd .. && rm -r my-project` are denied. Home and the project are protected under their real paths too, such as `/private/tmp/…` for `/tmp/…` on macOS. After a `cd` to a folder a variable decides, a relative recursive delete asks.

Arrays and functions are also judged by the words they stand for. Where a command line uses a whole array it assigns, as the command or among its arguments, the command is judged with the array's words in place. Where a function runs or passes on `"$@"`, it is judged at each call with that call's arguments. Forbidden commands are denied as if typed out, and `git add "${files[@]}"` passes. An array or `"$@"` that runs as the command itself always asks, unless its words are forbidden, so a helper such as `run() { echo "$*"; "$@"; }; run npm test` asks too.

A plain value that the same command surely gives a variable, once and before its use, or a loop is read as if written out: `D=/tmp/work; $D/run.sh` passes, and `D=~; rm -rf $D` is denied. Any other value stays unknown, and a recursive delete, a push target and a file mode ask unless they are written in place ([ADR-0026](adr/0026-guard-reads-written-out-values.md)).

guard-bash also asks before a command writes, moves or deletes the guards themselves: anything under `.claude/hooks`, `.claude/settings.json`, `.claude/settings.local.json` or `.archkeeper/config.json`, or a folder that holds one, through `rm`, `mv`, `tee`, `truncate`, `dd`, `sed -i`, the destination of `cp`, `ln`, `install` or `rsync`, an output redirect, `find … -delete` or `find … -exec rm`, `git rm`, `git mv`, `git stash -u` or `-a`, and similar. It asks too before `mv` or `git rm` takes away, or `rsync` writes into, your home or the project folder or a folder above one, such as `cd .. && mv my-project old`. Reading a guard file, as in `jq . < .claude/settings.json` or `cp .claude/settings.json /tmp/`, passes. A missing or emptied bundle makes `node` fail, and Claude Code goes on after a hook that fails, so this keeps one plain `rm` from turning a guard off. guard-secrets asks before a Write or Edit to the same files.

A force-push to a named main or master is denied, `git send-pack --force` included. A leased force-push that names no branch, or names `HEAD`, `@` or `--all`, asks, since it rewrites whatever branch is checked out.

A pager or editor that runs nothing else, such as `GIT_PAGER=cat` or `GIT_EDITOR=true`, passes.

On macOS and Linux, a quoted search pattern of `grep`, `egrep` or `rg` is not compared with the secrets file names as a glob when the whole line is plain. A pattern that is itself such a name still asks.

### When nobody can answer

In a `claude -p` run where nobody can answer, a command that would ask is refused. We saw that with Claude Code 2.1.358 on macOS. In auto mode, a question from a hook normally still reaches you: that we only read in Claude Code's documentation.

## guard-secrets

guard-secrets runs before every Write, Edit, MultiEdit and NotebookEdit. It denies a likely secret, such as a cloud, GitHub, Anthropic, OpenAI, Slack, Stripe, Google or npm key, a private key, a JWT, a URL with a password, or a random-looking value assigned to a name such as `API_KEY`, `*_SECRET`, `*_TOKEN`, `*PASSWORD`, `apiKey`, `clientSecret` or `accessToken`, and names the rule and the file but never the value. It asks before any edit to a `.env`, `.env.*` or `.envrc` file, templates such as `.env.example` aside. It also asks before an edit to a file in `node_modules/` or `.venv/` at the project root, judged by both the given path and its real path, since format-on-edit and the stop check take the tools they run from there, so a tool changed there would run at Claude's next edit or stop. A shell command that writes there, such as `npm install`, gets no such question.

The assignment rule needs at least 20 characters (32 for a hex value) with letters, digits and enough entropy. It skips values that hold a placeholder word such as `example`, `test`, `your` or `here`, and names such as `key`, `publicKey`, `integrity` or `checksum`, so placeholders and lockfile hashes pass. Behind a name in the style of `apiKey`, a call and a value of words and short numbers pass too, such as `cacheKey = 'user-settings-v2'`.

An edit is judged by the lines it leaves in the file: guard-secrets replays it on the file, so it also asks when an edit changes only the value behind a name such as `API_KEY`. When the text to replace is not in the file, there is no question, since Claude Code refuses such an edit itself; a secret in the new text is still denied. A test fixture that needs a token-like value takes `archkeeper:allow-secret` on its line; you confirm each new marked line once, and later edits that keep the line pass.

## The deny rules

`settings.json` gets `Read(**/.env)`, `Read(**/.env.*)`, `Read(**/.envrc)`, `Bash(rm -rf:*)`, `Bash(git push --force:*)` and `Bash(git push -f:*)`.

- They still apply when a hook cannot run, such as on a machine without Node.js.
- They match on the command prefix only, so the guards are the fine-grained layer. `Bash(rm -rf:*)` denies every command that starts with `rm -rf`, safe ones such as `rm -rf dist` included: run those yourself.
- `Read(**/.env.*)` also blocks reading `.env.example` with the Read tool, while guard-bash lets the shell read it.

## Options

Set them under `options.safety` in `.archkeeper/config.json`; the repository policies are off by default.

| Option               | Does                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `blockAiAttribution` | Denies AI co-author trailers and "Generated with" lines in commit and PR commands                                                     |
| `blockNoVerify`      | Denies skipping git hooks: `--no-verify`, `HUSKY=0` and pointing `core.hooksPath` elsewhere                                           |
| `denyCommands`       | Denies the commands you list, such as `terraform destroy`: the program, then its words in order, through wrappers and chains          |
| `checkCommands`      | The commands the [`relaxed`](#relaxed) permission preset lets run without asking                                                      |
| `checkFolders`       | Package folders, such as `packages/api`, where they may run without asking too                                                        |
| `optOut`             | Leaves out the deny rules (by exact string) and guards (`guard-bash`, `guard-secrets`) you list, once you run `npx archkeeper update` |

```json
{
  "options": {
    "safety": { "blockNoVerify": true, "denyCommands": ["terraform destroy"], "optOut": ["Bash(rm -rf:*)"] }
  }
}
```

To turn all of it off, for everyone who uses the project: `npx archkeeper parts off safety`. In a new project, `setup --parts -safety` leaves it out from the start.

While an option has the wrong type, or `denyCommands` has an empty entry, one of more than 200 characters or more than 500 entries, guard-bash asks before every command it does not deny and names the config, so a typo never silently drops a rule.

## Permission presets

`normal`, the default, adds no rule.

### Strict

`strict` (`setup --permissions strict`, or `options.permissions.preset` in the config, then `update`) asks before the common push, publish and release commands, `git reset --hard`, `git clean` and `sudo`.

- It asks in acceptEdits and bypassPermissions mode too; in `dontAsk` mode its rules refuse.
- It applies to everyone who uses the project, and needs Claude Code 2.1.295 or later.
- When a guard is missing, cannot start or runs out of time, Claude Code refuses the call. So without Node.js it refuses every shell command and every edit. We tried this with Claude Code 2.1.358 on macOS only.
- Its fifteen rules match only the plain form of each command: `git -C . push` matches none.
- It does not ask before everything that leaves the machine, such as an upload or a copy to another computer.

In auto mode, strict's rules still ask about the plain forms. A run that turns strict on prints a rule for your own `~/.claude/settings.json` that tells auto mode to be careful with the other forms. It is no guarantee: pushes to the project's own repository may still go through. archkeeper never writes that file.

<p align="center"><img src="media/permissions.gif" alt="archkeeper setup --permissions strict says in its plan that it applies to everyone on the project; then the fifteen commands it asks about" width="100%"></p>

### Relaxed

`setup --permissions relaxed` lets Claude run your project's own checks without asking: the build, test, lint and type check commands `setup` finds, at most eight. `setup` shows each command with the script it runs, and writes nothing until you say yes. In a script, `setup --yes --permissions relaxed` is that yes; `--yes` alone is not. In a shell that Claude Code started, `setup` refuses both: run it in your own terminal.

- Each command gets one exact rule in `.claude/settings.json`, so a command with another word still asks, and so does `npm test` where the rule says `npm run test`. `setup` records the same list as `options.safety.checkCommands`.
- It takes only `npm run`, `pnpm run` and `yarn run` with a usual script name, such as `test` or `lint`, and plain `pytest`, `ruff check .`, `mypy .` and `pyright`. It takes nothing that Bun, Deno, `uv run` or `poetry run` starts. Where a project has none of them, as one in Go alone, `relaxed` changes nothing, and `setup` says so.
- You commit the rules, so they hold for every teammate who trusts the folder.
- **A rule allows the command, not what the script does today.** Whoever changes the script changes what runs without asking.
- No rule is written while `.claude/settings.json` does not run guard-bash as archkeeper registers it, or sets `disableAllHooks`.
- A folder in `checkFolders` must lie inside the project and outside `node_modules`, and be a path, not a pattern. `setup` and `update` name the folders on every run, but don't ask about one you add by hand.
- guard-bash still asks when such a command may run outside the project folder and `checkFolders`, through `xargs`, or with a variable set. That needs Node.js: without it the guards do not run, and the rules still hold.
- In auto mode, the classifier no longer sees these commands. To have it check them again, add `{"autoMode": {"classifyAllShell": true}}` to your own `~/.claude/settings.json`.

To change the list, edit `checkCommands` and run `update` in a terminal, which asks before it adds a rule. Or run `setup --permissions relaxed` again, which looks for the commands anew. A rule stays when its script is gone from `package.json`, and holds again if the script comes back. Until then, `yarn run lint` runs a package's program called `lint`, if there is one. `update` and `check` name such a command.

To go back, run `setup --permissions normal`, or change the preset in the config and run `update`. Both remove these rules and keep the ones you wrote, an equal one too. `remove` does the same.

## Known limits

The guards are a safety net, not a sandbox. A guard judges the text of a command. It doesn't look into what a program or script then does, such as reading a whole folder.

### Commands

- guard-bash does not look inside runners it does not know: other package runners, task runners, remote shells, containers, and git commands that run a command they are given.
- It knows the database, cloud and container commands [listed above](#databases-cloud-and-containers) by their text. It does not open an SQL file, a migration or a script, and it knows no other programs of this kind.
- It does not see git aliases from your git config, or `.env` reads through tools that never name the file.
- It checks the `GIT_*` variables through which git runs a program, but not the generic `EDITOR`, `VISUAL` and `PAGER` that git falls back on, since so many other tools read them.
- `git checkout` with a single name can mean a branch or a file, and the text does not say which. guard-bash goes by whether a file or folder of that name exists in the session's folder, or in the one that `cd` or `-C` names, so it does not ask before every checkout that discards a file's edits. With `--ours` or `--theirs` a name is always a path, and it asks. A list of paths from a file or an array asks too.
- A value from a variable is checked only where it decides something security-relevant, so an option that comes from a variable can pass. For `gh api`, a variable or command output that is a word of its own asks; only in the address does a plain value from the same command count as written out. Setting a variable to a `.env` file asks too, unless it is set for one command only. A secrets file name that is put together from parts, typed in at run time or taken from an array item by item is not recognised.
- It doesn't read what goes to an interpreter outside its list, such as that of Deno, Bun, R, Lua, Julia or PowerShell. A download that `awk` hands to a shell only asks. A downloaded file that is run as a program of its own, or read through a file descriptor, passes.
- Code written inside a command for Python, Node.js or Perl is checked only for downloads, so anything else in it passes, a delete too. GNU `parallel` is not unwrapped. The `Bash(rm -rf:*)` rule does not match these either.
- `blockAiAttribution` matches the whole command line, not the parsed message arguments, so it also denies a line that commits and writes an attribution elsewhere, and it never reads a message file.
- Commands that erase a whole disk pass guard-bash. Writing a raw disk needs root on macOS and Linux, and `sudo` asks.
- guard-bash and the `Bash(…)` deny rules see only Claude Code's Bash tool. On Windows, Claude Code can run commands through its PowerShell tool instead, for example when Git Bash is missing, and nothing here checks that tool. Rules for PowerShell are planned ([#87](https://github.com/arbindpd96/archkeeper/issues/87)).

### Files and folders

- Secrets files are `.env`, `.env.*` and `.envrc`; other spellings, such as one that ends in `.env` or adds to it with a hyphen or an underscore, get no ask from either guard and no Read deny rule.
- A `find` filter that the starting folder already satisfies counts as narrowing, so such a delete passes.
- guard-bash follows `cd` and `pushd` for the commands after them, but not a folder that an option of a wrapper or a shell setting picks, and a `cd` inside a loop is followed once.
- guard-secrets knows the keys of common services and values that look random under a telling name, not every service's format, so it catches accidents and does not replace a secret scanner.
- guard-secrets cannot tell a hardlink's other names, so a hardlink to a `.env` file passes the name check; making one through the shell asks in guard-bash. What the shell writes into a file never reaches guard-secrets.
- The guards' own files are protected only from the writes guard-bash recognises. A path from a variable, a program outside its list, or a missing `node` can still turn a guard off. No native rule protects them, since a native rule only matters when the hooks cannot run.
- guard-bash looks at the folder a delete or copy names, not at each file it reaches. So one that starts above `.claude` and gets to the guards only through a name filter or through what is copied passes, and so does an archive unpacked over the project.

### Your setup

- `setup` warns about an `optOut` that leaves out a guard only until `.archkeeper/lock.json` records it, so a cloned repository whose committed `config.json` and `lock.json` both opt out sets up your copy without the guards and without a warning. Read `optOut` in `.archkeeper/config.json` before running `setup` on a repository you do not trust.
- guard-bash and the deny rules don't see what format-on-edit and the stop check run: your tools with their configs and plugins, and your tests, also those Claude has just edited. [What to trust](format-and-tests.md#trust-and-known-limits) says more.
- Other coding agents: see [what works where](other-agents.md#what-works-where).
- Both guards need `node` on PATH. Without it they do not run, and only the deny rules apply.
- A guard that takes longer than 10 seconds counts as failed, and Claude Code goes on without it.
