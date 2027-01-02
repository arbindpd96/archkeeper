# Format on edit and tests before done

After each edit, archkeeper can format and lint the file with your own tools. Before Claude says it is done, it can run your tests. This page says how to set both up and what to trust. The duplicate check, a hint about copied functions, is here too.

| What              | Name of the part  | In the sizes | On                                    |
| ----------------- | ----------------- | ------------ | ------------------------------------- |
| Format on edit    | `format-on-edit`  | medium, full | Where `setup` finds a formatter       |
| Duplicate check   | `duplicate-check` | full         | In TypeScript, JavaScript and Python  |
| Tests before done | `stop-check`      | full         | Once you say yes to your test command |

All three are hooks: small programs that Claude Code starts by itself ([ADR-0015](adr/0015-hook-runtime.md)).

## Format on edit

`setup` installs format-on-edit where it finds prettier, biome or ruff, or a `go.mod` in the project's root, and records the tools it finds as the part's `formatters` and `linters` in `.archkeeper/config.json`; it never changes a value the config already has. After each Edit, Write or MultiEdit of a file inside the project, the hook runs the tools that take the file's extension:

- prettier formats scripts (`.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`), JSON, CSS, SCSS, Less, GraphQL, HTML, Vue and YAML, but no Markdown, so archkeeper's marked blocks in `CLAUDE.md` and `AGENTS.md` keep their shape. biome formats scripts, JSON, CSS and GraphQL where prettier is not recorded.
- eslint lints scripts, reporting errors only and fixing nothing.
- For `.py` and `.pyi` files, `ruff format`, then `ruff check --fix`, or only `ruff check --fix` where black formats the project. ruff applies only the fixes it counts as safe, even where your ruff config sets `unsafe-fixes = true`.
- gofmt formats `.go` files. It comes with Go and needs no settings. Where your config already has a list of `formatters`, add `"gofmt"` to it yourself.
- Your own checks go in the part's `commands`, each a list of arguments that runs on every edited file with the file's absolute path added, such as `["node", "scripts/check.mjs"]`.

Formatting happens silently. Lint errors that remain go back to Claude, quoted as data and cut to 40 lines, and Claude fixes them before moving on; a tool that failed or crashed on that edit is named on a line of its own as not Claude's to fix. No tool runs on a secrets file such as `.env`. Nothing is downloaded or run through a shell: a Node.js tool runs from its own package in `node_modules` with the Node.js that runs the hook, ruff from `.venv` or PATH, and gofmt from PATH alone, never from a folder of the project. A version manager's starter, such as that of asdf or mise, runs in its own folder, so your own default version formats, and the Python version comes from ruff's settings, not from `requires-python`. The same holds for ruff from scoop on Windows, which also starts from a folder named `shims`. Everything else starts in the project, a command you name in `commands` too. A tool that is not installed is skipped with a one-time hint, and the tools share 25 seconds per edit: one still running then is killed, but a program it started, such as the native formatter biome's npm package starts, can keep running and may still write the file after the hook has answered, over an edit Claude makes next.

### Your own ESLint, Prettier and Biome

After `setup` and `update`, `eslint .` and `prettier --check .` say the same as before: each hook turns ESLint off for itself, and a marked block in `.prettierignore` leaves out archkeeper's two folders. That holds for Prettier options that leave archkeeper's Markdown and `settings.json` as written; others, such as `proseWrap: "always"`, can still report those.

Some ESLint configs still report the hooks, and need one line from you: add `{ ignores: ['.claude/hooks/archkeeper/'] }` to the list in your `eslint.config.js`. `setup` and `update` print it when your config looks like one of these:

- Its rules read types, through `projectService`, `parserOptions.project` or a type-checked preset.
- Its rules forbid a comment that turns ESLint off, as the recommended ones of `eslint-comments` and `unicorn` do.
- It sets `noInlineConfig`.

With Biome, leave the same folder and `.archkeeper/` out in your `biome.json`; archkeeper does not change that file.

## Duplicate check

The `duplicate-check` part, in `full`, runs none of your tools. After an Edit, Write or MultiEdit that adds a function at the top level of a TypeScript, JavaScript or Python file, its hook tells Claude when another file already has a function much like it, and names both with file and line.

- `setup` adds it where the project has a source file in one of these languages, in any folder, so a Go project with a web app in TypeScript has it too. A project in Go or Rust alone does without.
- `update` adds it with the first such file that git tracks (`git add` is enough), and takes it out when none is left. It says so each time. When git gives no answer, the part stays as it was.
- It is a hint and never blocks an edit. It compares names and structure only, so it can be wrong, and it misses many copies: it found 20 of the 34 duplicates we wrote to test it. So when it says nothing, that proves nothing.
- It reads the files that git lists, without ignored, generated, test and secrets-named files or links. Without git it does nothing.
- It leaves out hidden folders, submodules, and folders named for what is built, copied or only shown, wherever they are: `build`, `dist`, `out`, `target`, `coverage`, `vendor`, `env`, `migrations`, `fixtures`, `examples` and the like.
- Its index is a cache in `.archkeeper/local/duplicates/`, which git ignores and you can delete.
- To turn it off: `npx archkeeper parts off duplicate-check`. In a new project, `setup --parts -duplicate-check` leaves it out from the start. The index and the list below then stay where they are, and you can delete them.

The same hook keeps a lookup list in `.archkeeper/local/code-index.txt` of the files it reads: the functions, classes, types and exported constants it recognises, with their file, line and arguments, and the methods of each class. It does not see every form, such as `exports.name = function`, or code in a `.vue` file. One point in `CLAUDE.md` tells Claude to look a name up there first, and to search the code when it is not there.

- It is brought up to date when a session starts and after each edit, for a fraction of a second each time. In a big project it fills over the first sessions and edits; its first line says how many files are still missing. So a name that is not in it may still exist.
- A change that Claude makes with a shell command, such as `git switch`, gets into it at the next edit or session start.
- Where git takes longer than a second, it keeps what it knew and says in its first line that new files are missing.
- It takes in 3,000 files, and after that only those Claude edits. In a project that large, a new file gets into it only when Claude edits it or when git tracks it and there is room, and a file that git begins to ignore leaves it at the next session. Past 2,000,000 characters it leaves the methods out, then the last names, and says so in its first line.
- A text in quotes, such as a default value, stands there as `"…"`. Only one short word that says what an argument may be is kept, as in `mode: "r" | "w"`.
- The names of functions in a file that Claude may not read can stand in the list.
- If archkeeper cannot write it, for example because it is a link, Claude is told at the session's start to search the code instead.
- It stays on your computer.
- To do without it, set `"options": { "duplicate-check": { "codeList": false } }` in `.archkeeper/config.json` and run `npx archkeeper update`.

## Tests before done

- It is off until you say yes to your test command.
- It runs when Claude wants to stop and your uncommitted work has changed. Docs, pictures and [other files that are no code](proof.md#the-rules-in-full) do not count. Every file in a folder of tests or fixtures does, outside `docs/`, and so do `requirements*.txt`, `constraints*.txt` and `CMakeLists.txt`.
- A failure goes back to Claude, up to three times in one turn.
- After that Claude may stop, and you are told that the task is not done.

### Turn it on

`setup` shows the test command it found and sets it only if you say yes, or when you pass `--stop-check`. It proposes `npm run test` where `package.json` has a test script that exits on its own, whatever your package manager, else `pytest`. `--stop-check` asks nothing, so it sets only these two: any other command, such as `go test ./...`, needs your yes, even where `AGENTS.md` names it. Where `setup` has nothing to propose, it prints the line for `.archkeeper/config.json`: put [your command](#the-command) in, and `update` asks for your yes. Yarn Plug'n'Play installs no `node_modules`, so npm cannot run your test script's tools there and `setup` proposes no npm command; set `nodeLinker: node-modules` in `.yarnrc.yml` to use the check.

In a Go, Rust, .NET, Maven, Gradle or Zig project, `setup` and `npx archkeeper parts on stop-check` ask in a terminal about that language's own command, such as `go test ./...`. No is picked first, and a yes writes the command into the config. After a no, `parts on stop-check` asks and writes nothing more. They ask only where there is one clear command and the check finds its program on this computer. On Windows that takes an `.exe`, so Maven and Gradle are not offered there. They never offer `make`, `just` or a wrapper such as `./gradlew`, which the check does not run. If you said no before, `parts on stop-check` asks again; it never changes a command that is set.

Your yes covers the command as your project defines it at that moment, in that folder on that computer. For npm that includes every script in the project's own `package.json`, and the `.npmrc` there and in each folder above up to your home folder, since npm takes a workspace root's. It does not include the scripts of workspace packages below the project. `setup` and `update` show the script before they ask. When any of these changes, or in a new clone or worktree, the check runs nothing and tells you once; run `update` in a terminal to see the command and agree again. No hook can agree for you, and neither can a scripted `setup` or `update` without `--stop-check`. That flag agrees only to the command `setup` detects itself, so another one your config names needs your yes in a terminal.

### When it runs

- **Only for new changes.** A set of changes that has passed or failed before is not checked again. Work Claude commits before it stops is not checked; when the check had just failed on that work, you are told.
- **Not a second time.** When Claude ran the very same command by itself after its last change and it passed, the check does not run it again. That needs the part `proof`, which every size has.
- **Twice, if there is time.** A failing command is run once more. When it then passes, you are told that a test may be flaky and Claude stops as usual.
- **What Claude gets.** The last lines of a failure, quoted as data. When Claude changed nothing since the last failure, it may stop before the third try.
- **Your own changes count too.** A failure in your work, such as a test you wrote before the code, reaches Claude as well: it fixes what its changes caused and tells you about any other.
- **Only with git.** The check learns from git what changed, so it runs only in a git repository.

### The command

`checks.stop` holds the command as a list of arguments; a value of any other type, such as a plain string, runs nothing. The command can be:

- `npm test` or `npm run <script>`, with npm's own options only after `--`. The hook starts no shell itself and skips npm's pre and post scripts, while npm runs your test script as it always does.
- A tool's own bin from `node_modules`, such as `vitest`.
- A program from `.venv` or PATH, such as `pytest` rather than `python -m pytest`.

Shells, wrappers and package or task runners, such as `npx`, `uv`, `poetry`, `tox` and `make`, are refused, and a command the hook cannot run is skipped with a one-time hint. The command must exit on its own: a test runner in watch mode, such as `jest --watch`, `ng test` or `react-scripts test`, holds Claude's stop until the timeout, so `setup` proposes none, and you can pass its no-watch flag, as in `["npm", "test", "--", "--watchAll=false"]`.

A run that takes longer than `checks.stopTimeout` seconds, 300 by default, is killed with the processes it started and lets Claude stop, and you are told; raise the timeout, up to 580, if your tests need longer, and the check runs again once a work file changes. The repeat of a failing run shares the same time. A server the tests leave in the background is killed when the tests end on macOS and Linux, unless it moved to a process group of its own; on Windows a process left behind after a normal end keeps running. On a Linux system without `/bin/ps`, as in some small container images, a process that moved to its own group is not killed at the timeout either.

Lines of the output that look like they hold a secret, such as a GitHub token, are left out, and so are private keys and the values of environment variables whose names end like `_TOKEN`, `_KEY`, `_PASSWORD`, `_PASS`, `_PWD`, `_PAT` or `_AUTH`. Colour codes are removed first. A secret in a shape the check does not know, such as a password from your project's own settings file, can still reach Claude if a test prints it.

## Options

The options of each part go under its name in the config's `options`:

```json
{
  "options": {
    "format-on-edit": { "commands": [["node", "scripts/check.mjs"]] },
    "stop-check": { "checks.stop": ["pytest"], "checks.stopTimeout": 300 }
  }
}
```

To turn one off: `npx archkeeper parts off format-on-edit` or `parts off stop-check`. In a new project, `setup --parts -format-on-edit` or `--parts -stop-check` leaves it out from the start.

## Trust and known limits

**Use both hooks only in a project whose code you trust.** They run your tools and tests as written, with your full access and outside Claude Code's sandbox, and they don't ask first. The programs they refuse only catch mistakes.

- **Your yes is to a command, not to the code it runs.** Whoever can change your tests, their config, the scripts of workspace packages, the installed tools, Claude Code's settings for the project or the hooks decides what runs next, with no new yes.
- **Other people's code in your project counts too.** The tools load the configs of a repository Claude clones or downloads into it, and your test command may collect its tests.
- **Claude's own edits count too.** A config, a plugin, a test or a tool that Claude or a sandboxed command changes runs at the next edit or stop. In `acceptEdits` and auto mode almost nothing asks before such a change, nor in Manual mode while the sandbox allows commands by itself. `setup` and `update` warn while the sandbox is on.
- **[guard-secrets](guards.md#guard-secrets)** asks before some edits to the installed tools, not before a shell command that changes them.

If that is too much for you, [turn either one off](#options).

### After you take someone's changes

Run `npx archkeeper update`, or `update --dry-run`, which only shows the warnings. Like `setup`, it lists the commands the config sets, warns when `node_modules` or `.venv` came with the repository, and on a terminal asks before it writes. About format-on-edit's commands it asks each time, about the test command only until you have [said yes to it](#turn-it-on) here, and again once it changes. For the two folders it goes by what git tracks, or by whether the folder is there when git cannot say, so it can miss a folder that came another way, such as in an archive.

Until you run it, a pull, merge or checkout that adds a format-on-edit command or changes the installed tools takes effect at Claude's next edit or stop, with no warning. A changed `checks.stop`, `.npmrc` or script in the project's own `package.json` does not: the stop check waits for your new yes. A changed script of a workspace package needs none.
