# archkeeper

## 0.4.0

### What you get

- **One command to remember.** `npx archkeeper` looks at your folder, says what it found and asks what you want to do. It has a new look, and nothing is written before your yes.
- **Plain names.** In the terminal: `setup`, `check`, `scan`, `parts` and `remove`. In Claude Code: `/start`, `/save`, `/decide`, `/map` and `/fix`. `check` shows the three findings that matter most; `--verbose` shows all.
- **The commands live in your project,** as `/why` and never as `/archkeeper:why`, so a teammate has them after a pull.
- **Set up from inside Claude Code.** The plugin's one command, `/archkeeper:setup`, shows the plan, asks which size you want, and writes only after your yes. It also brings five agents, and nothing else.
- **archkeeper asks you before many commands that delete what git cannot bring back:** a database, cloud resources, a container's data, or the history of a repository. For example `terraform destroy`, `docker compose down -v`, `prisma migrate reset`, a `drop table` or `git filter-repo`. [The whole list](https://github.com/arbindpd96/archkeeper/blob/main/docs/guards.md#databases-cloud-and-containers).
- **No is picked where a yes takes protection away:** before `remove`, and before `parts off` or `update` when a guard or a protecting rule goes.
- **A session starts with what you ask.** While no feature is in progress, Claude is told to answer first, and to offer `/start` once after that, when the work will clearly take more than one session.
- **For long conversations:** when Claude Code shortens one, archkeeper asks for a summary that keeps your next step, your decisions and what failed. `check` tells you when a next step was lost anyway.
- **Your own checks without a question.** `setup --permissions relaxed` lets Claude run your project's build, test, lint and type check commands without asking. It shows each command with its script before your yes. The permission stays when somebody changes the script later.
- **Less for Claude to read.** The rules archkeeper writes ask Claude to read only the part it needs and to keep the output of test runs short. `check` says when the map, the decisions or the notes of a feature have grown too big.
- **A page that starts from your trouble:** [What is bothering you?](https://github.com/arbindpd96/archkeeper/blob/main/docs/problems.md)

### What changes for a project with 0.3.x

**Update the project first, then the plugin.**

```sh
npx archkeeper@latest update
```

It shows the plan and asks before it writes. Commit the result and restart Claude Code.

- **Then the plugin, if you installed it:** `claude plugin marketplace update archkeeper`, then `claude plugin update archkeeper@archkeeper --scope <scope>`. `check` prints both with your scope. Between the updates you see each command twice.
- **If you use the plugin in several projects, update all of them first, then the plugin.** The new plugin no longer brings the commands, so a project that still takes them from there has none until you update it.
- **The new name of each slash command:** `/new-feature` is now `/start`, `/handoff` is `/save`, `/adr` is `/decide`, `/update-map` is `/map` and `/doctor-fix` is `/fix`.
- **The slash commands get their short names.** One you changed stays and keeps working under its old name, and one you deleted does not come back. If your project has a command of its own called `/start`, `/save`, `/decide`, `/map` or `/fix`, yours stays and archkeeper's keeps its old name there. `update` says so, and `check` lists it.
- **If your project took its commands from the plugin,** `update` writes them into the project as files. It also takes archkeeper's offer of the plugin out of `.claude/settings.json`. Claude Code then turns the plugin off for everybody who installed it for the project, and `update` names the two commands that bring the five agents back.
- **Three options are gone:** `--skills`, `--offer-plugin` and `--no-offer-plugin`. A script that passes one stops with "unknown option" and writes nothing. Everything else in scripts and CI is as before: the old names `init`, `doctor`, `uninstall`, `inspect`, `modules` and `tokens`, the exit codes, and the fields of `--json`.
- **In a team, update together.** One person updates and commits; the others pull and restart Claude Code. From then on an older archkeeper stops in this project with an error and changes nothing, so everyone uses `npx archkeeper@latest`.
  - **If a build server runs `npx archkeeper check --strict` or `update --check`,** it takes the newest version. So both fail from this release until someone has updated the project and committed. To choose the day, write the version into both: [For a team](https://github.com/arbindpd96/archkeeper/blob/main/docs/check.md#for-a-team).
- **The new questions before a delete** only ask and never block. To block one for everybody, add it to [`denyCommands`](https://github.com/arbindpd96/archkeeper/blob/main/docs/guards.md#options). Where nobody can answer, as in a `claude -p` run, a command it would ask about does not run.
- **The guard, archkeeper's check of each command, reads a value written in the same command,** as in `D=/tmp/work; $D/run.sh`. This one now passes, and a delete is judged by the folder the variable names. [Counted once](https://github.com/arbindpd96/archkeeper/blob/main/benchmarks/agent-commands/README.md) on 2,000 commands that Claude Code typed in public projects, 0.4.0 asks about 61 (0.3.2: 109), lets 1,912 through (1,861) and blocks 27 (30). That is one list from 15 projects, most from one company and mostly Go, and a command that passes is not proven harmless.
- **The wait before each command is a little longer:** 55 ms now, 48 ms in 0.3.2, measured on one Mac, because the guard looks at more.
- **No question for an edit that cannot happen.** When the text Claude wants to replace is no longer in the file, archkeeper leaves it to Claude Code, which refuses the edit. A secret in the new text is still blocked.
- **More secret keys are stopped:** a random-looking value under a name such as `apiKey`, `clientSecret` or `accessToken` is now blocked too.
- **Each question with choices says which answer Enter takes.**
- **`setup` asks differently.** In a folder without git, making only new files needs no extra question. Superpowers and Spec Kit moved from a question to `setup --help`. Before you agree to a test command, `setup` and `update` show what it runs; a yes to the plan no longer covers it.

## 0.3.2

Better answers from `inspect` and `doctor`, and a clearer description of what archkeeper is. To move from 0.3.1:

```sh
npx archkeeper@latest update
```

It shows the plan and asks before it writes. No hook has changed since 0.3.1. In a team, update together: once one person has updated a project and shared it, 0.3.1 stops there with an error and changes nothing.

### Fixes

- **`inspect` sorts more environment variables by what they can do,** such as start a program or send data elsewhere. They include variables of Python, Java and Docker.
- **`inspect` now reports a project that turns off Claude Code's block on reading or writing outside its folders.** Its lists of settings, hook events and variables were compared with Claude Code's documentation on 1 January 2027.
- **`doctor` no longer warns about a long rule that loads only for some files** when its `"paths":` stands in quotes. It took such a rule for one that loads in every session.
- **`doctor` now counts a rule for every session when its `paths:` is empty, or holds a pattern in brackets that starts with `*` and has no quotes,** as in `paths: [*.py]`. That second form is invalid YAML, and Claude Code then loads the rule every time. Put the pattern in quotes: `paths: ["*.py"]`.
- **The README and the descriptions of the npm package and the plugin** say more plainly what archkeeper is: a setup tool for Claude Code that you run once in a project.

## 0.3.1

In most projects, your own ESLint and Prettier checks no longer fail because of archkeeper's files. To move from 0.3.0:

```sh
npx archkeeper@latest update
```

It shows the plan and asks before it writes. Restart Claude Code afterwards. In a team, update together: once one person has updated a project and shared it, 0.3.0 stops there with an error and changes nothing.

### Fixes

- **`eslint .` and `prettier --check .`** no longer report the kit's files after `init` and `update`. Each hook turns ESLint off for itself. Where you use Prettier, a marked block in `.prettierignore` leaves out `.archkeeper/` and the kit's hook folder; `uninstall` takes it out again.
- **`guard-secrets` asks you** when trying out the edits of one call takes longer than 3 seconds.

### Good to know

- **Some ESLint configs still report the hooks:** those whose rules read types or forbid disable comments, as the rules of `eslint-comments` and `unicorn` do. When `init` or `update` sees such a config, its Next steps name the one line to add.
- **Some Prettier options,** such as `proseWrap: "always"`, can still report the kit's Markdown or `settings.json`.
- **With Biome,** leave out `.archkeeper/` and `.claude/hooks/archkeeper/` in your `biome.json` yourself.

## 0.3.0

Look at a downloaded project before you open it, get archkeeper's skills and five agents as a Claude Code plugin, and keep your design values in one file. To move from 0.2.0:

```sh
npx archkeeper@latest update
```

It shows the plan and asks before it writes. Restart Claude Code afterwards.

### What is new

- **`inspect <folder>`** lists what the Claude Code setup of a downloaded project would run, allow or send, each with its file and line. It starts nothing, sends nothing and writes nothing. Run it from outside the folder.
- **A Claude Code plugin.** `init --skills plugin` takes the skills from the plugin, not from files in your project. `/why` is then called `/archkeeper:why`.
- **Five agents,** only in the plugin: `reviewer`, `security-reviewer` and `planner` can only read, `tester` writes and runs tests, and `docs` has no shell.
- **The plugin for your team.** `init --skills plugin --offer-plugin` prepares it for everyone on the project; each person still runs one install command.
- **Spec Kit from `init`.** If you choose it on a terminal, `init` can install it for you, only after a clear yes. It asks a second time before it lets Spec Kit replace files.
- **Design values in one file,** `docs/design/design.tokens.json`. `tokens validate` checks it, and `tokens import <file>` brings in an export, shows what would change and asks first.
- **A design module,** if you turn it on with `modules enable design-system`: a table of your design values, a rule for files of the user interface, and `/sync-design`. A hint tells Claude when it writes a fixed value that already has a name; it never blocks.

### What changes when you update

**In a team, update together.** Once one person has updated a project and shared it, `init`, `update` and `uninstall` of 0.2.0 stop there with an error and change nothing. Everyone then uses `npx archkeeper@latest`, and CI pins 0.3.0.

**`update` turns on no new part.** The plugin and the design module stay off until you ask for them. It changes four things:

- **The hooks** are replaced by new versions. Claude is no longer asked to run `/handoff` when only the kit's own files changed, such as after `update`.
- **Four skills** get small text changes: `/new-feature`, `/handoff`, `/adr` and `/why`. If you changed one, `update` merges.
- **The kit's block in `.gitignore`** gets two lines, so that notes your own agents keep stay out of git. If your team shares such notes, `update` warns you and names the line to add.
- **The kit's block in `CLAUDE.md`** has one new line: restart Claude Code after its instructions change. Permission and hook edits apply while it runs.

**In scripts and CI:** `doctor --strict` may fail where it passed, since it warns about more changed skills that run a command as they load. In the plan of `init` and `update`, a file of yours that stays is marked `yours stays`, not `conflict`. Where git left a conflict in a file with one of the kit's blocks, `update` names it, leaves that file alone and exits with 2. `reportVersion` stays 2.

**In `doctor`:** it counts one fault only once now, so some projects get a higher score. Don't compare scores of the two versions: in `--json`, the score's own `version` is 2 now. New checks look at the plugin, at its offer to your team, and at notes your own agents keep.

### Smaller fixes

- **Fewer questions.** `init`, `update` and `modules` ask about the stop check's command only until you agreed to it in this folder on this computer. They ask again when the command, a script in `package.json` or an `.npmrc` changes.
- **`init` moves the `$schema` line** of an existing config to its own version, as `update` does. A `$schema` of your own stays. If the line names a newer archkeeper, `init` stops and asks you to upgrade.
- **`uninstall` keeps a hook of your own** that stands in the same group as one of the kit's in `.claude/settings.json`, with `--force` too.
- **Open conflicts are named.** `init` names a conflict that an earlier `update` left. `init --skills plugin` and `modules disable` warn when they leave a file with one.
- **The duplicate check** compares the words in function names better, so it finds copies such as `checkAdmin` and `isAdmin`. It builds its index again once.
- **Emptied files go.** When `update` or `modules disable` takes the kit's last block out of a file and nothing else is in it, the file is removed.
- **Easier to read:** `init --dry-run` prints the plan last, after the diffs. In a terminal, long sentences break between words. When you changed one of the kit's blocks and `init` updates the others, the plan says so.

### Good to know

- **If the skills come from the plugin,** each person on the project has to install it. Other coding agents can't load it, so they lose the skills. `init --skills local` goes back.
- **The plugin alone protects nothing.** Guards, hooks, rules and settings always come from `init`. Its agents add about 125 tokens to every session.
- **`inspect` never says that a project is safe.** It judges nothing and doesn't look at the code. What it could not read in full is listed as not checked. It exits with 1 when it found something or could not read everything. For a project you don't trust, use a container or a virtual machine.
- **What the agents may change is partly only an instruction.** `tester` has a shell, so nothing stops it from changing more than tests.
- **`tokens import` removes nothing,** names what it doesn't understand, and exits with 2 when something is left to look at. We have not tried a real export from Figma yet.
- **The design hint found 45 of the 59 fixed values** we tested it on. Silence proves nothing.
- **Spec Kit's files are yours.** `update` and `uninstall` never touch them.
- The guards and memory hooks are for Claude Code. We have not tested the kit in other agents, and the hooks may block Copilot's commands and edits.

## 0.2.0

Updates now merge with your changes, `doctor` helps you fix what it finds, and Claude is asked to show what it ran. To move from 0.1.0:

```sh
npx archkeeper@latest update
```

It shows the plan and asks before it writes. Restart Claude Code afterwards.

### What is new

- **Updates that merge.** Where you and the kit both changed a skill or a block, `update` combines the two. Where both changed the same lines, it marks a conflict, and `/resolve` helps you settle it. Settle it before you go on: the marks stay in the file, `AGENTS.md` included, until you do.
- **A report when a task is done:** what changed, what Claude ran and what you can check yourself. If it is missing, a hook asks once for each set of changes, and again if your tests fail after the report.
- **`doctor` in any project,** set up or not, with a score from 0 to 100 for your memory files.
- **Guided fixes.** `/doctor-fix` drafts them, and you say yes or no to each with `npx archkeeper fix` in your own terminal.
- **Coding rules** for TypeScript, JavaScript, Python and four frameworks, loaded only with matching files. (medium and full)
- **Hints about old notes,** when your project map or feature memory no longer matches the code.
- **A stronger test check.** While your tests fail, Claude is sent back up to three times, not once. (full)
- **A hint about duplicates,** when Claude writes a function that already exists. (full)
- **Easier setup.** `init --guided` asks at most three plain questions. The first `init` asks which other agents you use, and `init --agents` shares the rules with them later. `init` can install Superpowers, only after a clear yes. `modules` turns single parts on and off.
- **More questions, if you want them.** `init --permissions strict` makes Claude Code ask before common push, publish and release commands, `git reset --hard`, `git clean` and `sudo`. It holds for everyone who uses the project: each person needs Node.js and Claude Code 2.1.295 or later.
- **Fewer needless questions.** On macOS and Linux, a guard no longer takes some quoted search patterns for the name of a `.env` file.
- **Guards that catch more.** They ask before, or deny, more risky commands than before.

### What changes when you update

**In a team, update together.** Once one person has updated a project and shared it, archkeeper 0.1.0 stops there with an error for everyone else, and so does a CI job that pins 0.1.0. Nothing is lost: everyone uses `npx archkeeper@latest`, and CI pins 0.2.0.

**Agree once more to the test check.** If you use it, your tests no longer run before Claude finishes until you run `update` in a terminal and agree. Answer Yes to each question it asks, and read before you press Enter: the one about these commands has No preselected. Each person does this on their own computer, and again when the command, a script in `package.json` or an `.npmrc` file changes.

**CI may turn red.** `doctor --strict` checks more, and it warns until you have run `update`. `update` exits with 2 while a conflict waits. All `--json` reports now have `reportVersion` 2, with new fields such as `mode` in `doctor`'s.

**`update` adds these parts:**

| Part | Presets | Name |
| --- | --- | --- |
| The report, with its Stop hook | all | `proof` |
| `/resolve` and `/doctor-fix` | all | `resolve`, `doctor-fix` |
| Rules for the languages and frameworks it finds, and an ESLint or Ruff config where no linter is set up | medium, full | such as `typescript-rules` |
| The duplicate hint | full | `duplicate-check` |

`update` lists the new parts above its plan.

- **`update` also adds the module `permissions`,** in every preset. It adds no rule until you choose `strict`.
- **To leave one out,** run `npx archkeeper@latest modules disable proof`, for example, instead of `update`. It brings in all the rest.
- **Four of the kit's blocks in `AGENTS.md`** are reworded, so that other agents can follow them too. Where you changed a block, `update` merges.
- **The safety block, one of them,** also gets three lines that tell agents to write commands plainly, so that the guards can check them without asking you. If you don't want them, delete them.
- **A `denyCommands` list** may have at most 500 entries of at most 200 characters. Shorten a longer one first, or a guard asks before every command.

### Good to know

- The kit asks for the report but does not check it, so it can be incomplete or wrong.
- The duplicate hint found 20 of the 34 copies we tested it on, 59%. Silence proves nothing.
- With Next.js 15, a new ESLint config can make `next build` report errors. With a new `ruff.toml`, Ruff no longer uses the settings in your own user folder for that project.
- Each session loads about 250 tokens more than with 0.1.0.
- The guards and memory hooks are for Claude Code. We have not tested the kit in other agents, and the hooks may block Copilot's commands and edits.

## 0.1.0

The first usable release. One command sets up Claude Code in a TypeScript, JavaScript or Python project, on macOS, Linux or Windows:

```sh
npx archkeeper init
```

It shows a plan and asks before it writes. Add `--dry-run` to only look. Everything it adds is a file in your repository, and your own text is never overwritten. Restart Claude Code afterwards.

### What you get

The default preset is `medium`. It has everything here but the last point.

- **Memory for each feature.** `/new-feature` starts a file with the goal, decisions and next step. Claude gets these back in every new session and after `/compact`. `/handoff` saves your progress.
- **Safety guards.** Destructive commands such as `rm -rf ~` or a plain force-push are blocked, and so are likely secrets that Claude writes into files. Before other risky commands, such as `git reset --hard`, Claude Code asks you.
- **Decision records.** `/adr` records a decision, and `/why` answers from the records with file and line. (medium and full)
- **A map of your project** in `docs/architecture.md`, which Claude checks before it creates something new. `/update-map` keeps it current. (medium and full)
- **Format on edit** with your project's own prettier, biome or ruff. Errors from eslint or ruff go back to Claude. (medium and full)
- **Tests before done.** Your tests run before Claude finishes. Off until you say yes. (full)

`init` can also print the install commands for Superpowers and Spec Kit. It installs neither.

### Living with it

- `npx archkeeper update` brings in fixes. Where you changed a kit file, it keeps yours and puts the new version beside it.
- `npx archkeeper doctor` checks the setup and your memory files, and changes nothing.
- `npx archkeeper uninstall` removes what the kit added and you left unchanged, and keeps a backup.

### Good to know

- You need Node.js 22.17.1+, 24.4.1+ or 26+ on your PATH, and Claude Code 2.1.277 or later. Without Node.js the hooks, guards included, don't run.
- The guards catch common mistakes. They are not a sandbox. On Windows they don't check commands that Claude Code runs through PowerShell.
- Some safe actions are blocked too: every command that starts with `rm -rf`, such as `rm -rf dist`, and reading `.env.example` with Claude's Read tool. You can [change these rules](https://github.com/arbindpd96/archkeeper/blob/main/docs/guards.md#options).
- Formatting and tests run your project's own tools with your full access, outside Claude Code's sandbox. Use them only in projects you trust.
- `init`, `update` and `uninstall` exit with 2 when they finished but left something for you to review. `doctor` exits with 1 when it finds errors.
- Codex, Cursor and Copilot can read the rules in `AGENTS.md`, and so can Gemini CLI once you name the file in its settings, but the hooks and commands are for Claude Code. We have not tested the kit with GitHub Copilot CLI, where the hooks may block commands and edits.
- `update` does not merge your edits with new versions yet. That is planned for 0.2.
- This release has no npm provenance, because of an open npm bug (npm/cli#9969).

archkeeper makes no network calls of its own. Tell us what broke or helped with the "v0.1 feedback" form under Issues.

## 0.1.0-rc.0

### Minor Changes

- 8c8c819: Add the architecture-map module to medium and full. `init` now writes `docs/architecture.md` where the project has none, and never touches it again: the detected stack, a table of the folders `git ls-files` lists (two levels deep, submodules included, 40 rows at most, with build, vendor and `.archkeeper/` folders left out) whose Purpose column Claude fills in, the entry points that `package.json` (`bin`, `main`, `exports`) and `pyproject.toml` (`[project.scripts]`) declare, each value in a code span and none over 100 characters, and an empty index block reserved for a later version. `git ls-files` reads only git's index, so it runs no filter program and fetches nothing, and `init` runs it only while the map is still to be written; without git or a repository, the table asks for `/update-map` instead. The new `/update-map` skill brings the map up to date after a module, package, command or shared util is added or removed, and may run `git ls-files` without a prompt, nothing else; it keeps to the seed's rules: the same folders left out, at most 40 rows and 20 entry points, and the index's two marker lines. An AGENTS.md block tells agents to check the map before creating anything and to update it afterwards. With `.claude` linked to a folder outside the project, init now refuses unless `architecture-map` is left out as well.
- 47fdda5: `init` now offers Superpowers and Spec Kit, off by default, and only prints how to add them. Right after the preset, an interactive run asks whether to add Superpowers, Spec Kit or both, defaulting to no; the new `--with superpowers,speckit` flag (either name or both) answers in a scripted run. An answer to the question or to `--with`, a no included, goes to `compose` in `.archkeeper/config.json`, so a later run reuses it without asking, as it does the preset; `--yes` alone records nothing, so a later interactive run still asks. A yes prints the exact commands under Next steps, and a run with `--with` prints them again even when it changes nothing: `claude plugin install superpowers@claude-plugins-official --scope project` for Superpowers, and `uv tool install specify-cli==1.2.1`, pinned to the version known to work, then `specify init --here --integration claude` for Spec Kit, with a warning to commit first, since `specify init --here` may replace files when it merges, and to read `specify init --help` before passing `--force`. Nothing is run, installed or downloaded. `modules/compose.json` records the versions known to work (Superpowers 7.0.0, Spec Kit 1.2.1), their commands, and the skill names and prefixes the kit's own skills keep clear of. The `--json` output now includes the compose choice and, as `nextSteps`, the Next steps an apply prints, the commands and the warning among them.
- 1af50d4: Validate the modules and presets that ship with the package on every run, and publish JSON Schemas for module manifests and the project config in `schema/`.
- 74ab0a3: Add `doctor`, a read-only health check of the install and of the memory files Claude Code loads. It reports an old Node.js or Claude Code, a lock, config or base copy that is missing or broken, kit files that are gone, a hook that differs from the kit's or fails its self-test, safety guards and deny rules that are off, settings a project file cannot set, and sidecars that wait; and in `CLAUDE.md`, `AGENTS.md`, the rules and what they import, imports that lead nowhere, that Claude Code reads differently or that lie past its fourth hop, an `AGENTS.md` that never reaches Claude, files that are too long, git conflicts, and paths, package scripts and script files that do not exist. Each finding names its file and line, why it matters and one fix, and `(local)` marks one in a file only your machine has. doctor changes nothing and makes no network call; it starts git, `node --version`, `claude --version` and the self-test of each hook that is exactly the kit's. It exits 1 on an error, and with `--strict` on a warning too, else 0; `--json` prints one line that `schema/report.schema.json` describes. In a project without an install it stops and names `init`.
- dafefde: Feature folders may now have single dots in their names, such as `docs/features/v0.1-login/`. Session start and the memory reminder ignored such features without a word, and `/new-feature` turned `v0.1-login` into `v0-1-login`. A name is lowercase letters and digits joined by single hyphens or single dots; names that worked before work the same way.
- 4ea2c33: Add the feature-memory module to every preset and the knowledge module to medium and full. `init` now writes a feature memory template (`docs/features/_template/MEMORY.md`) and a mistakes log (`docs/mistakes.md`), plus, in medium and full, a decision log (`docs/decisions.md`), an ADR template (`docs/adr/0000-template.md`) and a glossary (`docs/glossary.md`); each doc is written only where the project has none, and never touched again. It also writes the modules' skills under `.claude/skills/` (two in small, four in medium and full) and an AGENTS.md block per module that names only the docs the preset writes. `/new-feature <name>` starts a feature's MEMORY.md from the template and makes it the active feature in the gitignored `.archkeeper/local/active-feature`; `/handoff` saves a session's progress to it; `/why <topic>` answers from the recorded decisions and cites each source by path and line; `/adr <title>` records a numbered ADR and lists it in the decision log. Claude Code's autocomplete shows the argument that `/new-feature`, `/why` and `/adr` each take. init's next steps now suggest `/new-feature`. With `.claude` linked to a folder outside the project, init now refuses unless the modules that write under `.claude` (safety, feature-memory and knowledge) are all left out.
- e86bd00: Add the format-on-edit module to medium and full, where detection finds prettier, biome or ruff; elsewhere `init` leaves it out and prints why, naming the stacks in effect, as it now does for every module it leaves out, and `init --json` lists each under `dropped` with its reason. Its hook runs after each Edit, Write or MultiEdit of a file inside the project: the formatter, then the linters `.archkeeper/config.json` records (prettier, else biome, plus eslint for TS/JS; `ruff format`, then `ruff check --fix`, which applies only safe fixes even where the project's config sets `unsafe-fixes`, for Python), then any extra `commands`, each an argument array the file's path is appended to. prettier leaves Markdown alone, so the blocks the kit keeps in `AGENTS.md` and `CLAUDE.md` keep the shape the lock records, and no tool or command runs on a secrets file such as `.env`, `.env.local` or `.envrc`, whose lines a failing check would print back to Claude. `init` records the tools it detects as the module's `formatters` and `linters` when the config sets neither list, and never changes a value the config has. Where the config `init` reads sets `commands`, `init` names them under the plan, says to remove them unless you trust whoever wrote them, and, on a terminal, asks before it applies, defaulting to no, also while the module is left out but the hook `init` installed earlier stays; it does the same when git tracks files in `node_modules` or `.venv`, where the hook would find the repository's own copies of the tools rather than yours, and when either folder exists where git cannot say, as in a copy downloaded without `.git`, and while Claude Code's sandbox is on, since hooks run outside it and the tools would load, unsandboxed, configs a sandboxed command wrote, naming the `--modules` flag that leaves the module out. guard-secrets now also asks before an Edit or Write to a file in `node_modules` or `.venv` at the project root, where the hook finds its tools. Tools come from the project itself: a Node.js tool's own bin in `node_modules`, run with the Node.js that runs the hook, and ruff from `.venv` or PATH; never npx, a download, a shell, npm or a `.cmd` or `.bat` shim. Formatting is silent; what the linters leave goes back to Claude, cut to 40 lines, each line they printed escaped, invisible format characters such as tag characters included, and quoted with `> ` under a header that says it is data, not instructions, with a tool that failed or crashed on that edit, such as a prettier whose config is broken, named on a line of its own as not Claude's to fix. A tool that is not installed is skipped, with a hint that shows once on the machine. Module options can now also be a number or a list of commands, and a module's `when` can name detected `tools`. With `.claude` linked to a folder outside the project, init now refuses unless `format-on-edit` is left out as well.
- bac89f2: Add `init`: it detects a TS/JS or Python project's stack (package manager, formatters, linters, type checkers, test runners and commands), shows the plan grouped as create, modify, conflict and skip, asks, and writes CLAUDE.md importing AGENTS.md, an AGENTS.md block with the project's commands, ignore rules for local files and `.archkeeper/config.json`, never touching the user's own text. `--dry-run` prints a unified diff, and `--yes`, `--json` or CI run it without questions. The CLI now has `--cwd`, `--yes`, `--json` and `--debug`, one-line errors with a `Try:` fix, and exit codes 0, 1 and 2.
- e395105: Add the install engine that `init` and `update` will run: a pure planner; merge-safe blocks, json, owned and create-only strategies that never overwrite a user edit; path safety for every write and delete; and a transactional apply with lockfile v1, compressed base blobs, private backups kept only in real state folders spelled as the kit names them, and rollback. `schema/lock.schema.json` describes the lock.
- ba55b95: Module manifests take an optional `retired` list: the owned files, such as a hook bundle in `{{brand.hookDir}}`, that a module wrote in an earlier kit version, so `update` can delete each one while it is still as the kit wrote it. A retired path follows the rules of a file target, may name a bundle in the hook folder, and may not name a file that any module of the kit still writes. An optional `retiredEntries` does the same for the blocks (by file and id), the ask and deny rules and the MCP servers (by name) a module no longer writes, which `update` and `uninstall` then remove while unchanged; a retired block may not be in a kit state file, and no module may still write a retired entry. `schema/module.schema.json` describes both.
- 7c7e818: Add three memory hooks to the feature-memory module in every preset, registered in exec form in `.claude/settings.json`. session-start, on every session start and after compaction, injects the active feature's Next step, Goal and last five Decisions, then, after compaction, the snapshot taken before it (one saved in the last 15 minutes), and in medium and full the Overview of `docs/architecture.md`, in that priority order and cut at the preset's cap of 1,200, 3,000 or 4,000 characters; with no active feature it injects one line asking Claude to ask which feature, and to offer `/new-feature`. pre-compact saves the time, the branch and `git status --short` (50 lines at most) to `.archkeeper/local/snapshots/latest.json` before compaction, without calling a model. memory-stop asks Claude to run `/handoff`, once per change set, when tracked files other than docs changed after the active feature's MEMORY.md was last saved. Since a commit can set the active-feature pointer or a memory's status, session-start, memory-stop and `/handoff` ask Claude to confirm the feature with the user once a session before acting on its memory. All three hooks let Claude go on whenever they cannot do their job, and run git only from absolute PATH folders outside the project, with no shell, no lazy fetch and one 3-second deadline; neither they nor `init` run `git status` in a repository whose own config sets a filter program or a partial clone's promisor remote. Every hook's `--self-test` now runs its samples in a temp folder, never in the project.
- f68e223: Write every Markdown file the way Prettier leaves it with its default options, so running `prettier --write .` in a project no longer reshapes the kit's blocks into what would read as your edits. Each managed block in `CLAUDE.md` and `AGENTS.md` now has a blank line after its begin marker and before its end marker, and the Commands table in `AGENTS.md` and the Layout table in `docs/architecture.md` are padded as Prettier aligns them. The map's Layout leaves out a folder whose name holds a character from U+1100 on, such as a CJK character or an emoji, since Prettier counts those as two columns; `/update-map` can still add it. A lock that a formatter reformatted, or that an autocrlf checkout changed, now counts as unchanged, so it is never rewritten for its layout alone. Prettier options that rewrap prose, such as `proseWrap: "always"`, still reshape the blocks.
- 8c8e5e8: The `--json` reports of `init`, `update`, `uninstall` and `doctor` now start with `reportVersion`, which is 1. It goes up when the format changes, so a script can tell.
- dbaa823: Add the safety module to every preset. `init` now installs two guard hooks, registered in exec form in `.claude/settings.json`, and six native deny rules (`Read(**/.env)`, `Read(**/.env.*)`, `Read(**/.envrc)`, `Bash(rm -rf:*)`, `Bash(git push --force:*)` and `Bash(git push -f:*)`), adding the SchemaStore `$schema` only where the file has none. guard-bash parses each Bash command and denies destructive ones, such as a recursive delete of home, a force-push wherever the flag stands or a download piped into a shell, and asks before irreversible ones, git commands that run a program through config or the environment, and shell access to `.env` files. guard-secrets denies likely secrets in written files, naming the rule and the file but never the value, and asks before `.env` edits and new `allow-secret` lines. Both fail closed. New `options.safety` settings: `blockAiAttribution`, `blockNoVerify` and `denyCommands`, off by default, and `optOut`, which leaves out deny rules or guards on purpose; `init` warns the first time it meets one.
- d150c5b: Add the stop-check module to the full preset. Before Claude stops, its hook runs your test command when uncommitted work other than docs differs from the last commit and that set of changes has neither passed nor failed before, so work Claude commits before it stops is not checked; a failure goes back to Claude once for each set of changes, with the last lines of its output, each escaped, invisible format characters such as tag characters included, and quoted with `> ` under a header that says they are data, not instructions, and asks Claude to fix it only if its own changes caused it, since the set includes your own uncommitted work; a run that a signal ends on its own, such as a crash, fails with the exit code a shell reports, such as 139. It learns what changed from git, so it needs a git repository: where git cannot say, it runs nothing and says so on stderr, and `init` warns when it turns the check on in such a folder. It runs nothing until `checks.stop` is set in the module's options in `.archkeeper/config.json`: an interactive `init` shows the detected command (`npm run test` where package.json has a test script, whatever the package manager, else `pytest`), says that the check runs it without asking, and so whatever it collects in the folder, code Claude writes, clones or downloads included, and that the command must exit on its own, and sets it only when you say yes, the default being no, which it records as `[]` so it does not ask again; a scripted `init` sets it only with the new `--stop-check` flag. `init` proposes no test script that starts a watcher, such as `jest --watch`, `ng test` or `react-scripts test`, which would hold every stop until the timeout, and no npm command in a Yarn Plug'n'Play project, which installs no `node_modules` for npm to run the script from. While it is unset, `init`'s Next steps say the check is off and how to turn it on, offering `--stop-check` only where `init` finds a test command. Where the config `init` reads already sets `checks.stop`, as a cloned repository's may, `init` names the command under the plan, says to remove it unless you trust whoever wrote it, and, on a terminal, asks before it applies, defaulting to no, also while stop-check is left out but the hook `init` installed earlier stays, which Next steps then say still runs; `--stop-check` keeps such a command and says so when it is not the detected one, and where the only test command it finds belongs to a stack that `--stack` or the config's `stack` leaves out, it says so, names the stack and gives the `--stack` value that adds it. `init` warns and asks the same way when git tracks files in `node_modules` or `.venv`, where the hook would find the repository's own copies of the tools rather than yours, and when either folder exists where git cannot say, as in a copy downloaded without `.git`, and while Claude Code's sandbox is on in `.claude/settings.local.json`, `.claude/settings.json` or `~/.claude/settings.json`, since hooks run outside it, so the check would run, unsandboxed, a test a sandboxed command wrote, naming the `--modules` flag that leaves the module out. npm runs only as `npm test` or `npm run <script>`, through npm's own JS entry with `--ignore-scripts`, so no pre- or post-script runs; any other command is a JS bin from `node_modules` or a program from `.venv` or PATH, never a shell, wrapper, package or task runner such as `npx`, `pnpx`, `uv`, `pixi`, `poetry`, `tox` or `make`, and a command the hook cannot run is skipped with a one-time hint. `checks.stopTimeout` (seconds, default 300, at most 590) bounds a run: one that does not finish is killed and lets Claude stop, and one whose tests left a process holding its output, such as a server started in the background, still counts with its exit status once the timeout ends the wait. Where it cannot record a result, it lets Claude stop with a note that says how the run ended. The shared hook runtime got smaller, so every hook bundle shrank. With `.claude` linked to a folder outside the project, `init` with the full preset now refuses unless `stop-check` is left out as well.
- f7aa820: Add `uninstall`, which takes out what the kit added and you left as it wrote it, and keeps everything else: unchanged kit files and create-only docs; the kit's blocks in `CLAUDE.md`, `AGENTS.md`, `.gitignore` and `.gitattributes`, each with the blank line the kit put beside it, so a file the kit only added to comes back byte for byte, except that one that ended without a newline keeps the one the kit added; the kit's entries in `.claude/settings.json` and `.mcp.json`, keeping every comment and every entry of yours, so a file you had comes back deep-equal, except an empty list or object of yours that the kit added to, which goes with its entries; a file the kit created once nothing else is in it, and the empty folders it created; the sidecars it offered; and `.archkeeper/`, but its backups. A block, file or entry you changed stays and is listed, as do a file you added to a kit folder, a sidecar you edited, and the `.gitignore` block while a file it ignores, such as a `CLAUDE.local.md` in any folder, is there; `--force` removes what you changed too after a yes, or `--yes` in a script, but never a doc you edited. uninstall backs up every path it touches under `.archkeeper/local/backup/`, which it leaves, and prints where; it lists each deny rule it removes by name. `--dry-run` prints the plan and a diff of each file it edits, and `--json` prints one line that `schema/report.schema.json` describes. It exits 0 when everything the kit added is gone, 1 on an error or a cancel, and 2 when it kept what it lists. It starts no program, makes no network call, and asks a project still under an earlier name of the kit to run `update` first.
- 0abbc4b: Add `update`, which takes kit fixes and config changes without ever overwriting your edits. It renders the kit again from `.archkeeper/config.json` with the running version: a block or kit file you left alone is replaced, while one you changed is kept and the kit's version goes to a sidecar beside it (`<file>.archkeeper-new`) for you to review and commit together with `.archkeeper/lock.json`; kit entries in `.claude/settings.json` and `.mcp.json` are added and changed, and removed once their module is left out or its manifest retires them, together with a list or object they leave empty and a file left as `{}`, an entry you changed is kept, and your own entries are never touched; a module the config now leaves out loses the files, blocks and entries you never changed, but not a doc it created, such as `docs/decisions.md`, or a `.gitignore` block while a file it ignores, such as a `CLAUDE.local.md` in any folder, is there. update lists each sidecar, each kit entry it keeps because you changed it, each lock entry no module could own and each deny rule it removes, warns on every run about each safety deny rule or guard the settings lack or `removed[]` lists, and each guard that `disableAllHooks` turns off or whose registration is changed, while `optOut` does not name it, and checks what `init` checks: the commands the config sets, the tools git tracks in `node_modules` or `.venv`, and the sandbox. It records format-on-edit's detected tools while the config sets none, and moves the config's `$schema` to its own version. `--check` writes nothing and exits 1 when anything would change, else 2 while a sidecar waits, else 0; `--dry-run` prints a unified diff; `--json` prints one line that the new `schema/report.schema.json` describes. update refuses a lock or config a newer kit wrote, rebuilds a lock with git conflict markers, needs `--yes` to write without a terminal, starts no program but `git ls-files`, and makes no network call.
- f6732c4: `update` moves a project set up under an earlier name of the kit to the current names: the state folder with its config, lock, base blobs and backups, the hook bundles the lock lists, every managed block's markers, the hook paths in `.claude/settings.json` (your other changes to a registration kept), and each sidecar the kit wrote, as it is. A sidecar you edited and files the kit did not write stay where they are, and the plan lists them, with the moves by folder. While the state is still under the earlier name, `update --restore` asks you to run `update` first.
- 32287df: `update --restore <path>` puts back one kit file as the running kit writes it, after backing it up: an owned file or create-only doc you deleted (a create-only doc you changed is rewritten whole, and the backup keeps your version), or the blocks and `.claude/settings.json` or `.mcp.json` entries you deleted from a file, which then leave `removed[]`. Every other path, the config and the rest of the lock stay as they are. It refuses an owned file you changed (move or delete it first), a path the config does not render, a path outside the project and `--check`; with nothing to put back, it says why and exits 0.

### Patch Changes

- a007aee: When a run deletes the last file the kit wrote in a folder, such as a skill's folder under `.claude/skills/`, the folder goes too, once the lock is written; a folder that holds anything else, the project root and the kit's backups always stay.
- 987b17e: On Windows, `doctor` no longer confuses two files whose internal file numbers are almost the same. Before, it could very rarely read a file from outside the project as if it were the project's own, and only if a folder was replaced at the very moment `doctor` was reading it.
- f1bf455: guard-bash now asks before a command whose program an array or `"$@"` supplies, quoted or not, and judges the words of an array assigned in the same command line, so a forbidden command among them is denied. Arrays that only supply arguments, as in `git add "${files[@]}"`, still pass.
- 94756b9: guard-bash now asks before every `git checkout --ours` or `--theirs` that names a path, one path included. The guards guide says how a `git checkout` with a single name is judged.
- a69f32a: guard-bash now also judges arrays and functions by the words they stand for, as the command itself or among its arguments, so a forbidden command is denied as if typed out. It still asks before an array or `"$@"` runs as a command. It asks before a `git checkout` that takes a list of paths from a file or an array.
- 9375a08: init, doctor and the hooks now also skip `git status` and `git check-ignore` in a repository whose own config sets a partial clone filter on a remote, as they do for a promisor remote.
- b09c056: guard-bash now asks before a `gh api` call when any word of its own comes from a variable or command output, and before a command line that sets a variable to a `.env`, `.env.*` or `.envrc` file, templates aside. A `gh api` call that spells out DELETE is still denied. A variable set for one command only, as in `ENV_FILE=.env npm test`, still passes, and so do variables in `--jq` and `-f` values.
- 17d5130: `init` shows a short plan grouped by folder; `--verbose` lists every file.
- 96fd9fc: `init` detects an existing `@AGENTS.md` import in CLAUDE.md with Claude Code's own import rules and the same Markdown lexer version, so it never wrongly leaves out its import, and it gives up quickly on input that would be slow to read. A new import block now goes after YAML frontmatter.
- ad42cc1: JSON that nests more than 500 levels deep, in the settings files, `.mcp.json`, `package.json` or the kit's own config and lock, no longer crashes a command with "Maximum call stack size exceeded". The command names the file and stops before it writes anything; a `package.json` like that is skipped with a warning.
- 369bb0b: Beside a `.claude/settings.json` that is a symlink, a folder or not UTF-8 text, `init` and `update` now say to replace it with a regular UTF-8 file or to keep the sidecar. The general advice, to delete the sidecar and run `update`, only made `update` write it again and exit 2 each time.
- 92f434f: `init` now also warns about your own hooks when `.claude/settings.json` is a symlink, saying the kit's hooks on the same events wait in the sidecar, and no longer warns while `disableAllHooks` is on, when neither would run.
- ebef195: `init` now warns when your project already has hooks of its own, in `.claude/settings.json` or `.claude/settings.local.json`, on events the kit adds hooks to, since Claude Code would run both. The warning names the events and the files, never a command, and does not come back on a second run.
- 71f0458: `--dry-run` is short enough to read. `init`, `update` and `uninstall` now show what would change in the files you already have. New files, which the plan names, and the kit's own generated files are only counted in one line. Add `--verbose` to print every diff as before.
- 81ff96b: The README names the oldest Claude Code the kit supports, 2.1.277, and says that without Node.js on your PATH no safety guard runs. It also says what the deny rules cost, how large the package is and how much each preset loads into a session.
- 6d4954a: The advice `init` and `update` print for sidecars now says to run `npx archkeeper update` once you have taken what you want from each and deleted it, before you commit. That run records your choice in `.archkeeper/lock.json`; without it, `update --check` exited 1 on a project whose sidecars were all resolved.
