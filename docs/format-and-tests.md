# Format on edit and tests before done

After each edit, the kit can format and lint the file with your own tools. Before Claude says it is done, it can run your tests. This page says how to set both up and what to trust. The duplicate check, a hint about copied functions, is here too.

| Part              | Module            | In the presets | On                                    |
| ----------------- | ----------------- | -------------- | ------------------------------------- |
| Format on edit    | `format-on-edit`  | medium, full   | Where `init` finds a formatter        |
| Duplicate check   | `duplicate-check` | full           | From the start                        |
| Tests before done | `stop-check`      | full           | Once you say yes to your test command |

All three are hooks: small programs that Claude Code starts by itself ([ADR-0015](adr/0015-hook-runtime.md)).

## Format on edit

`init` installs format-on-edit where it finds prettier, biome or ruff, and records the tools it finds as the module's `formatters` and `linters` in `.archkeeper/config.json`; it never changes a value the config already has. After each Edit, Write or MultiEdit of a file inside the project, the hook runs the tools that take the file's extension:

- prettier formats scripts (`.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`), JSON, CSS, SCSS, Less, GraphQL, HTML, Vue and YAML, but no Markdown, so archkeeper's marked blocks in `CLAUDE.md` and `AGENTS.md` keep their shape. biome formats scripts, JSON, CSS and GraphQL where prettier is not recorded.
- eslint lints scripts, reporting errors only and fixing nothing.
- For `.py` and `.pyi` files, `ruff format`, then `ruff check --fix`, or only `ruff check --fix` where black formats the project. ruff applies only the fixes it counts as safe, even where your ruff config sets `unsafe-fixes = true`.
- Your own checks go in the module's `commands`, each a list of arguments that runs on every edited file with the file's absolute path added, such as `["node", "scripts/check.mjs"]`.

Formatting happens silently. Lint errors that remain go back to Claude, quoted as data and cut to 40 lines, and Claude fixes them before moving on; a tool that failed or crashed on that edit is named on a line of its own as not Claude's to fix. No tool runs on a secrets file such as `.env`. Nothing is downloaded or run through a shell: a Node.js tool runs from its own package in `node_modules` with the Node.js that runs the hook, and ruff from `.venv` or PATH. A tool that is not installed is skipped with a one-time hint, and the tools share 25 seconds per edit: one still running then is killed, but a program it started, such as the native formatter biome's npm package starts, can keep running and may still write the file after the hook has answered, over an edit Claude makes next.

## Duplicate check

The `duplicate-check` module, in the full preset, runs none of your tools. After an Edit, Write or MultiEdit that adds a function at the top level of a TypeScript, JavaScript or Python file, its hook tells Claude when another file already has a function much like it, and names both with file and line.

- It is a hint and never blocks an edit. It compares names and structure only, so it can be wrong, and it misses many copies: it found 20 of the 34 duplicates we wrote to test it. So when it says nothing, that proves nothing.
- It reads the files that git lists, without ignored, generated, test and secrets-named files or links. Without git it does nothing.
- Its index is a cache in `.archkeeper/local/duplicates/`, which git ignores and you can delete.
- To turn it off: `npx archkeeper modules disable duplicate-check`. In a new project, `init --modules -duplicate-check` leaves it out from the start.

## Tests before done

- It is off until you say yes to your test command.
- It runs when Claude wants to stop and your uncommitted work, docs aside, has changed.
- A failure goes back to Claude, up to three times in one turn.
- After that Claude may stop, and you are told that the task is not done.

### Turn it on

`init` shows the test command it found and sets it only if you say yes, or when you pass `--stop-check`. It proposes `npm run test` where `package.json` has a test script that exits on its own, whatever your package manager, else `pytest`. Yarn Plug'n'Play installs no `node_modules`, so npm cannot run your test script's tools there and `init` proposes no npm command; set `nodeLinker: node-modules` in `.yarnrc.yml` to use the check.

Your yes covers the command as your project defines it at that moment, in that folder on that computer. For npm that includes every script in the project's own `package.json`, and the `.npmrc` there and in each folder above up to your home folder, since npm takes a workspace root's. It does not include the scripts of workspace packages below the project. `init` and `update` show the script under the plan. When any of these changes, or in a new clone or worktree, the check runs nothing and tells you once; run `update` in a terminal to see the command and agree again. No hook can agree for you, and neither can a scripted `init` or `update` without `--stop-check`. That flag agrees only to the command `init` detects itself, so another one your config names needs your yes in a terminal.

### When it runs

- **Only for new changes.** A set of changes that has passed or failed before is not checked again. Work Claude commits before it stops is not checked; when the check had just failed on that work, you are told.
- **Twice, if there is time.** A failing command is run once more. When it then passes, you are told that a test may be flaky and Claude stops as usual.
- **What Claude gets.** The last lines of a failure, quoted as data. When Claude changed nothing since the last failure, it may stop before the third try.
- **Your own changes count too.** A failure in your work, such as a test you wrote before the code, reaches Claude as well: it fixes what its changes caused and tells you about any other.
- **Only with git.** The check learns from git what changed, so it runs only in a git repository.

### The command

`checks.stop` holds the command as a list of arguments; a value of any other type, such as a plain string, runs nothing. The command can be:

- `npm test` or `npm run <script>`, with npm's own options only after `--`. The hook starts no shell itself and skips npm's pre and post scripts, while npm runs your test script as it always does.
- A tool's own bin from `node_modules`, such as `vitest`.
- A program from `.venv` or PATH, such as `pytest` rather than `python -m pytest`.

Shells, wrappers and package or task runners, such as `npx`, `uv`, `poetry`, `tox` and `make`, are refused, and a command the hook cannot run is skipped with a one-time hint. The command must exit on its own: a test runner in watch mode, such as `jest --watch`, `ng test` or `react-scripts test`, holds Claude's stop until the timeout, so `init` proposes none, and you can pass its no-watch flag, as in `["npm", "test", "--", "--watchAll=false"]`.

A run that takes longer than `checks.stopTimeout` seconds, 300 by default, is killed with the processes it started and lets Claude stop, and you are told; raise the timeout, up to 580, if your tests need longer, and the check runs again once a work file changes. The repeat of a failing run shares the same time. A server the tests leave in the background is killed when the tests end on macOS and Linux, unless it moved to a process group of its own; on Windows a process left behind after a normal end keeps running. On a Linux system without `/bin/ps`, as in some small container images, a process that moved to its own group is not killed at the timeout either.

Lines of the output that look like they hold a secret, such as a GitHub token, are left out, and so are private keys and the values of environment variables whose names end like `_TOKEN`, `_KEY`, `_PASSWORD`, `_PASS`, `_PWD`, `_PAT` or `_AUTH`. Colour codes are removed first. A secret in a shape the check does not know, such as a password from your project's own settings file, can still reach Claude if a test prints it.

## Options

Both modules' options go under their module's name in the config's `options`:

```json
{
  "options": {
    "format-on-edit": { "commands": [["node", "scripts/check.mjs"]] },
    "stop-check": { "checks.stop": ["pytest"], "checks.stopTimeout": 300 }
  }
}
```

To turn one off: `npx archkeeper modules disable format-on-edit` or `modules disable stop-check`. In a new project, `init --modules -format-on-edit` or `--modules -stop-check` leaves it out from the start.

## Trust and known limits

Trust these commands as you trust your `package.json` scripts: the hooks run them as written, and the programs they refuse only catch mistakes. format-on-edit's tools load your project's own configs and plugins, such as `eslint.config.js`, and the stop check runs whatever your test command collects, without asking. The same goes for a repository Claude clones or downloads into the project: the tools load its configs, such as `lib/prettier.config.mjs`, when Claude edits a file there, and the test command collects its tests, such as a `conftest.py`.

When the config `init` or `update` reads already names such commands, as a cloned repository's may, the command lists them under the plan and, on a terminal, asks before it applies. It does the same when git tracks files in `node_modules` or `.venv`, where the hooks would find the repository's own copies of the tools rather than yours, and when either folder exists where git cannot say, as in a copy downloaded without `.git`. That check sees only what git tracks: where git answers, a folder the repository's `.git` leaves untracked or ignored, as a downloaded archive's may, gets no warning.

`init` and `update` check all of this only when they run, while the hooks read the config and look up their tools again on every run. So a later pull, merge or checkout that adds a format-on-edit command to `.archkeeper/config.json`, or files to `node_modules/` or `.venv/`, takes effect at Claude's next edit or stop with no warning. A changed `checks.stop`, script in the project's own `package.json` or `.npmrc` does not: the stop check waits for your new yes. After you take a teammate's changes, or any from someone you do not fully trust, run `update`: like `init`, it warns on every run while the config sets commands or git tracks files in either folder, and on a terminal asks before it writes. `update --dry-run` shows the same warnings and writes nothing.

Your yes is to a command, not to all the code it runs, and no such check can protect you from that code. Whoever can change one of these decides what runs at Claude's next stop, with no new yes:

- the tests, their config files, and any file they load;
- the scripts of workspace packages, when your script runs them, as `npm test --workspaces` does;
- the installed tools, which include everything in `node_modules/.bin`, even a program named like your shell, and `.venv`;
- the environment Claude Code starts hooks with, such as `NODE_OPTIONS`, which a project's `.claude/settings.json` can set;
- the hook file itself, or its registration in `.claude/settings.json`.

[guard-secrets](guards.md#guard-secrets) asks before some edits to the installed tools, not before a shell command that changes them.

Hooks run outside Claude Code's sandbox, with your full access. So whatever a sandboxed command writes in the project for them to run, such as a tool config or plugin, a package in `node_modules`, a program in `.venv`, a test, or the config's `commands`, runs unsandboxed at Claude's next edit or stop. None of it waits for a prompt in `acceptEdits` mode, in auto mode (Claude Code's default since 2.1.283, which approves edits in the working folder without its classifier) or, for a Bash command that writes the file, in Manual mode while the sandbox auto-allows commands; `init` and `update` warn while the sandbox is on. Leave either module out if that matters to you.
