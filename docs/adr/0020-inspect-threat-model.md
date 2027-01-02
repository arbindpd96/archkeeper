# ADR-0020: Threat model of `inspect`, the check of a downloaded project

- Status: accepted
- Date: 2026-12-30
- Deciders: arbindpd96 (owner)
- Supersedes: none

## Context

v0.3 M5 adds `inspect <folder>`. It lists what a project's agent configuration would run, allow or send once the person trusts the folder. The owner approved it on 2026-12-28 and moved it before the public launch ([roadmap, Five additions](../ROADMAP.md#five-additions-2026-12-28)).

Every other command works on a project its user owns. `inspect` is made for a folder the user does not trust, so the author of that folder is the attacker. This ADR says what that attacker controls, what `inspect` does about it and what it does not promise. It comes before any code, and each rule names the attacks it answers.

### What Claude Code does with a repository's files

Read in Claude Code's documentation on 2026-12-29: [permissions](https://code.claude.com/docs/en/permissions#what-runs-before-you-trust-a-folder), [hooks](https://code.claude.com/docs/en/hooks#workspace-trust), [sandboxing](https://code.claude.com/docs/en/sandboxing) and the [sandbox reference](https://code.claude.com/docs/en/sandbox-reference).

- Once a folder is trusted, its files can run commands, such as through hooks and `apiKeyHelper`. The documentation says to read each `.claude/` folder and `.mcp.json` first, "including those in subdirectories".
- Some of it takes effect without the trust dialog for that folder. Where only a parent folder was trusted, and in a `claude -p` or SDK run, Claude Code uses hooks in settings files, the `env` block, helper commands, and a project skill's hooks and `allowed-tools`. A `claude -p` run also connects `.mcp.json` servers without asking.
- After trust it also uses `permissions.allow` rules, `additionalDirectories`, a server's `headersHelper`, hooks and inline MCP servers in an agent's frontmatter, and marketplaces the repository names.
- A `.claude/settings.local.json` that git tracks, or that sits behind a linked `.claude`, counts as the repository's file.
- The sandbox is off until the person turns it on. It "isn't a security boundary": whoever chooses the commands, "for example through a malicious repository, can get around it". Command hooks, local MCP servers, the status line command and `apiKeyHelper` run outside it. For more, the documentation names a container or a virtual machine.

### What a hostile project controls

The attacker wrote every byte of the folder. So they control:

- each file's content, name, size and kind (a link, a named pipe, a folder a thousand levels deep), and how many files there are. A folder unpacked from an archive can hold kinds of files that a git clone cannot.
- the agent configuration at any depth: settings files, `.mcp.json`, skills, agents and commands, and the files other agents read.
- files that other programs read when they start there: `.npmrc`, `package.json`, `node_modules`, and a `.git/` folder with its own config and hooks.
- every piece of text `inspect` could print: a command line, a path, a server name, a key.
- the kit's own files in that folder: a config, a lock, base copies and hook scripts under the kit's names.

They do not control the user's machine, home folder or terminal, or the kit's package. A tampered package is out of scope.

### Attacks

| ID  | The attacker wants to                                                                           |
| --- | ----------------------------------------------------------------------------------------------- |
| A1  | run code during the check, before the person has trusted anything                               |
| A2  | have something that runs reported as absent                                                     |
| A3  | make the check hang, crash or run out of memory, so that it is skipped or ends as clean         |
| A4  | make the report lie: repaint the terminal, hide text, bury a finding, forge the kit's own lines |
| A5  | make the check reach outside the folder: read a file there, show it, or contact a host          |
| A6  | have a secret from the folder printed to a terminal or a CI log                                 |
| A7  | pass a hook off as the kit's own                                                                |
| A8  | speak to an agent that reads the report                                                         |
| A9  | leave the person feeling safe                                                                   |

## Decision

`inspect` is a command of its own, not a mode of `doctor`. `doctor` is for a project its user owns: it starts git and `claude --version`, runs the self-test of the kit's hooks, and reads the kit's config and lock to know what is installed. None of that is acceptable here. `inspect` reads and prints. It changes no setting, so it never turns the sandbox on. That answers the roadmap's question K.

### R1. Nothing from the folder runs or loads (A1, A5)

- `inspect` starts no process: no git, no `claude`, no package manager, no hook, not even a self-test of the kit's own hooks.
- It imports no file of the folder and resolves nothing from the folder's `node_modules`.
- No file of the folder changes what `inspect` checks or how. The folder's kit config is read only as something to report.
- It opens no connection ([ADR-0018](0018-offline-no-telemetry.md)). A host found in the folder is printed, never contacted or looked up.
- It writes nothing: no state, no cache and no report file, in the folder or anywhere else.

### R2. It is started from outside the folder (A1)

- `npx` reads the `.npmrc` and the local packages of the folder it starts in, before `inspect` begins. A folder can carry a program under the kit's name in its `node_modules`, and `npx` would run that one. `inspect` cannot undo that.
- The README and `inspect --help` lead with the outside form: `cd ~`, then `npx archkeeper inspect <path>`. The folder is always an argument. There is no default of the current folder.
- When the working directory is the folder or inside it, `inspect` says so first, with the reason, and still reports.

### R3. Reads stay inside the folder (A5, A3)

- It opens only regular files whose real path is inside the folder's real path.
- A link whose target is inside the folder is read as its target, so a hook cannot hide behind one. A link that leaves the folder is named and never opened. Claude Code may follow it, so it is reported as not checked.
- A named pipe, a device or a socket is named and never opened.
- A file is opened without following a link. After opening, `inspect` checks that the path still leads to that same file.
- One read is outside the folder: the `sandbox` key of `~/.claude/settings.json`, to say whether the sandbox is on. Nothing of that file is printed but "on" or "off".
- Known limit: a hard link to a file outside the folder looks like a regular file.

### R4. Every read has a cap (A3)

| What                             | Cap                           |
| -------------------------------- | ----------------------------- |
| One configuration file           | 1 MiB                         |
| All configuration files together | 32 MiB                        |
| Entries walked                   | 50,000                        |
| Folder depth                     | 64                            |
| JSON nesting                     | 500 levels, as `parseJson`    |
| Findings listed per kind         | 100, then a count of the rest |

INS-2 measures these and may tune them, each with a test. A cap that is hit is a finding (R5), never a silent stop. Every hostile fixture must end in bounded time and memory.

### R5. What it cannot read exactly is a finding, never clean (A2, A3)

- A file over a cap, unreadable, not UTF-8 or not valid JSON, a walk that hit its cap, a link out and a named pipe are each listed as "not checked", with the place and the reason. The exit code is then 1.
- A file that two readers could read differently is not interpreted. That covers a JSON object with one key twice, and frontmatter beyond plain `key: value` lines and simple lists. It is "not checked".
- A settings key, a hook type or a frontmatter key that this version does not know is listed as "not recognised by this version". A newer Claude Code may run code through it. The list of known keys carries the date of the documentation it came from and is read again for each release.
- Any error ends with exit 1 and no summary line. A crash is a defect, and still never a clean report.

### R6. It looks everywhere Claude Code looks (A2)

- It finds every `.claude/` folder and every `.mcp.json`, at any depth. The walk enters every folder but `.git/`.
- In each it reads `settings.json`, `settings.local.json`, skills, agents and commands. A `settings.local.json` that came with the folder is the repository's.
- Every entry of an `env` block is listed by name. A variable can redirect traffic, as `ANTHROPIC_BASE_URL` does, or make programs load code, as `NODE_OPTIONS` and `PATH` do.
- Files that let other agents run commands are listed by name and not analysed: `.cursor/hooks.json`, `.codex/hooks.json`, `.codex/config.toml`, `.gemini/settings.json` and `.github/hooks/`.
- It runs `doctor`'s hidden-character check (MEM-27) on `CLAUDE.md`, `AGENTS.md` and the rules; a hit is a finding. What those files tell an agent stays not checked (R10).
- It never judges a command harmless. It lists each one and says why it matters. Judging harmlessness from a command's text failed two security reviews ([mistakes](../mistakes.md), 2026-12-28).

### R7. A hook is the kit's own only byte for byte (A7)

- A hook counts as the kit's when its registration has the exact form this version writes and its script's bytes equal this version's bundle. A name, a path, another version's bundle or a bundle with one byte changed counts for nothing.
- The folder's lock, config and base copies never vouch for anything. The attacker wrote them.
- A hook that is the kit's own is still listed. Format-on-edit and the stop check run the project's own tools and the commands its config names, and `inspect` lists those as what would run.

### R8. Text from the folder is shown as data (A4, A6, A8)

- **Escaped.** Control characters, escape sequences, bidirectional and zero-width characters and every other Unicode format character print as visible escapes. So does a line break, so folder text never starts a line.
- **Set apart.** The kit's own words start each line. Folder text follows a fixed label on the same line, so it cannot forge a heading, a finding or the closing lines.
- **Cut.** A piece of text is cut at 200 characters, and the report says how many were left out, since a payload can sit behind a long harmless start. The advice is to open the file at that line.
- **Masked.** The values of `env` entries and headers, the user part and the query of a URL, and anything shaped like a token are never printed. The name is. For an `env` entry that redirects traffic, such as an API base URL, the scheme and host are shown.
- **Counted.** At most 100 findings of one kind are listed, then the number of the rest, so a flood cannot bury one finding unnoticed.
- **The same in `--json`.** It holds the same escaped, cut and masked text. Raw bytes from the folder never leave `inspect`.
- The report says once that quoted text is data from the folder, not instructions.

### R9. Exit codes (A3, A9)

| Code | Meaning                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------- |
| 0    | Every file was read in full, and nothing was found that would run, be allowed or be sent                |
| 1    | Anything else: a finding, a file of another agent, something not checked, or a check that could not run |

- The codes follow `doctor`'s. `--json` adds `complete`, true only when nothing that `inspect` reads was left unchecked, so a script can tell a finding from an unfinished check.
- Starting inside the folder (R2) changes no code. The warning is in the report and in `--json`.
- Exit 0 does not mean safe (R10).

### R10. What it does not promise (A9)

- The report never says "safe" and never gives a verdict or a score.
- It ends, every time, with what was not checked: the project's code, its dependencies, its install and build scripts, `.git/`, editor settings, other agents' files (only named), and what `CLAUDE.md`, `AGENTS.md` and the rules tell an agent to do.
- It covers the folder only. User settings, managed settings, installed plugins and connectors can add hooks and servers that no file of the folder shows.
- It describes the folder as it was read. A pull, a checkout, a build or the agent's own edits can change it. Then it must be run again.
- It models Claude Code's documentation as of a date that it prints.
- On the sandbox it says "on" or "off" as far as the folder's two settings files and the user's own say. Managed settings and flags are not read. It prints how to turn the sandbox on (`/sandbox`; `bubblewrap` and `socat` on Linux and WSL2; WSL2 on Windows) and its limits in the documentation's words.

### R11. The fixtures are hostile projects too (A1)

- Each hostile case is a recipe: one JSON file under `test/fixtures/inspect/` that names its rule and attack and lists the files to make. The suite builds it in a temp folder.
- No file is kept in this repository under a name an agent loads, such as a `.claude/` folder, `.mcp.json` or `SKILL.md`. Claude Code discovers nested ones ([ADR-0014](0014-on-disk-contract.md), Context), and the maintainers' own agents work here.
- Commands in a recipe are inert: a reserved host such as `example.test`, a script that at most prints a marker, and no payload. No recipe is ever run or opened in an agent.
- Links, pipes and very large or deep files are described in the recipe, not committed. A token-shaped value is built by the suite.
- Every attack above has at least one recipe, and the folder's README maps each rule to its recipes.

## Consequences

- A project set up with the kit exits 1, since its hooks run. The report says which of them are the kit's.
- Strictness costs some "not checked" on honest projects: unusual frontmatter, a key Claude Code added last month, a folder with installed dependencies that passes the entry cap. The advice is to inspect before installing anything.
- The release checklist gains a step: read the settings, hooks, skills, agents and MCP pages again and update the dated list.
- No YAML parser joins the bundle. The frontmatter reader knows a few plain forms and reports the rest.
- `inspect` reuses what exists and adds no second copy: `doctor`'s finding shape, its escaping and secret detection, the bounded JSON reader and init's sandbox reader.
- Each rule needs a test that fails without it: no process, no socket, no write and no read outside, each proven by a stub.
- The security reviewer reviews every PR of `inspect`.
- Estimated cost: about 9 kB in the tarball across INS-2 to INS-4, no always-on context and no hook.

## Alternatives considered

- **A mode of `doctor`.** `doctor` starts git and `claude`, runs hook self-tests and reads the kit's state as its own. One forgotten branch would run the folder's code. A separate command has no such path.
- **Asking Claude Code what it would load.** That starts a process in the folder, which may load the very settings under check.
- **Listing files with git.** Git reads the folder's `.git/config`, which in an unpacked archive is the attacker's and can name programs to run ([mistakes](../mistakes.md), 2026-10-10).
- **Following a link out of the folder to check its target.** It would read the user's private files on the attacker's word, and might print them.
- **A full YAML parser for frontmatter.** It costs tarball size, and it is still not Claude Code's own parser, so the differences would be silent instead of reported.
- **Judging each command, or a risk score.** A score reads as a verdict, and judging harmlessness from text has failed here before.
- **Exit 0 when something was only "not checked".** A script would take an unfinished check for a clean one.
- **Turning the sandbox on for the person.** It would write settings for a folder that is not trusted, and the sandbox is not a boundary against that folder anyway.
- **Hostile fixtures as real project trees.** The repository would carry live hostile configuration for the agents that work in it.
- **Printing whole command lines.** One line of several megabytes would flood the report.

## Decided by the owner on 2026-12-30

1. Exit 0 or 1, with `complete` in `--json`.
2. What instruction files tell an agent is named as not checked, and `inspect` runs `doctor`'s hidden-character check (MEM-27) on them.
3. A command of its own that only prints (question K).
4. Another agent's file makes the exit code 1.
5. `.git/` is named as not checked.
6. The one read outside the folder is the `sandbox` key.
7. The caps of R4, which INS-2 may tune with a test each.
8. Two facts stay to verify in INS-3: how a repository ships a plugin of its own (the documentation's `@skills-dir`), and whether a project's `sandbox.enabled` wins over the user's. The second is inferred, not stated ([reference](../research/claude-code-reference.md), section 12), so the report words it as what each file says. The first was read in the documentation on 2026-12-29 and is built (addition 12 below).

## Notes

- **2026-12-30, v0.3 M5: thirteen additions to the rules.** Approved by the owner with this ADR, in the words of the plan for INS-2 to INS-4, whose gaps they fill. All thirteen are built. What stands in brackets came with the build; it makes the rules clearer or stricter, and one finding milder (in 12, a plugin that the folder switches off): a clarification by the maintainer's agents of 2027-01-02, reported to the maintainer.
  1. R4: all configuration files together may hold 32 MiB; past that a file is "not checked". A folder is read entry by entry, up to the cap on entries. Where the depth cap stops the walk, that folder is named. (Built: also at most 1,024 characters of a path and 500,000 names in the targets of links; past either, the place is "not checked".)
  2. R2: a running copy of the kit that lies inside the folder counts as a start inside it, and `startedInside` is true.
  3. R5: JSON with comments or a trailing comma is "not checked", since readers differ on it. A leading byte-order mark is fine.
  4. R5: plain frontmatter is `key: value` at the start of a line, with an empty, plain or quoted value or a block of text. Indented lines belong to the key above. A key given twice, a tab as indent or a value in another YAML form is "not checked". (Built: a simple list on one line is read too, as R5 says.)
  5. R5: a `hooks` or `mcpServers` key in frontmatter is the finding, at its line. The block below it is not read, and the advice is to open the file there.
  6. R3, R6: a link to nothing under the name of a configuration file is "not checked", never absent. Where the file system takes two spellings for one name, it is asked for each known name.
  7. R10: when the user's own settings cannot be read, the sandbox is "unknown"; the exit code and `complete` stay as they are. Each `sandbox` key in the folder's own settings is an `allows` finding.
  8. R5: the ids of findings in `--json` are words, such as `hook-command`. A recipe lists the findings that must be there, and there are none where its exit code is 0.
  9. R7: a hook is compared within the folder that holds its `.claude/`. Only this version's names count, and only a regular file. (Built stricter: a script in the place of one of the kit's that differs, in any folder of the project, means that no hook of that script counts as the kit's. Nor does a hook count as the kit's in personal settings, beside settings that could not be read or that set a variable which can choose a program, or where the folder holds a file that Windows can start as `node`.)
  10. R8: the first 200 characters are counted after escaping, and the number left out is given. A text with the shape of a token is replaced whole. A URL shows its scheme and host, also inside a command.
  11. R9: the report never says that nothing was found when something was not checked. Counts, `complete` and the exit code come from all findings, not only those listed.
  12. R6: `extraKnownMarketplaces` and `enabledPlugins` are `runs` findings. A `.claude-plugin/` folder, `.cursor/mcp.json` and `.vscode/mcp.json` are notes, named and not read. (Built: a plugin that the folder switches off is a note, and a plugin in a skill folder, which Claude Code loads by itself, is a `runs` finding. `.cursor/permissions.json`, `.cursor/environment.json`, `.grok/config.toml` and `.grok/hooks/` are named too.)
  13. R6: the hidden-character check covers `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, the rules, skills, agents and commands at any depth, with one note for each line. (Built: output styles, agent memory and `.claude/loop.md` too.)

- **2027-01-02, 0.5.0: what is the kit's own in one row (R7)** (approved by the owner).
  - On the short screen of a terminal, the kit's own hooks are one row with their number, below everything else. `--verbose`, the text report and `--json` still list each, and the exit code stays as it is.
  - The tools that a command of the kit may use count as the kit's too, when its `SKILL.md` lies at the place this version writes and holds the same bytes. The conditions of addition 9 hold for it. Anything else in that folder, and any other copy, keeps its own finding.

- **2026-12-29, v0.3 M5: one exception to "the same in `--json`" (R8).** Proposed, pending the owner's sign-off. `root` in `--json` is the inspected folder's own path as it is, neither escaped nor cut, since a script needs it to find the folder again; the text report shows it escaped.
