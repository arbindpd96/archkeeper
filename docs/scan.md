# Scan a downloaded project

A project you download can bring its own Claude Code setup: programs that start by themselves (hooks, MCP servers), permissions and skills. Some of it runs as soon as you tell Claude Code that you trust the folder, and in a `claude -p` run, as scripts use it, even before. `scan` lists it first.

```bash
cd ~
npx archkeeper scan Downloads/some-project
```

**Start it from outside the folder.** `npx` reads settings of the folder it starts in and can run a program there. `scan` warns you when you started it inside, but by then that code may have run.

`scan` only reads and prints. It starts no program, not even git, opens no connection and writes nothing.

**Then, before you open the project:** open each file the report names, at its line. For a line with characters no editor shows, follow the advice below it, which a terminal shows with `--verbose`. If you don't understand what an entry does, or something was not checked, don't trust the folder: ask somebody, or open it only in a container or a virtual machine.

<p align="center"><img src="media/scan.gif" alt="A project brings a hook that calls curl; archkeeper scan names its file, line and command, and runs nothing" width="100%"></p>

## What the report says

In a terminal you get the first five findings with a short sentence each, and how many more there are. Add `--verbose` to see every finding with its reason and advice. A pipe, a file and CI always get the whole report:

```text
Would run (1):
- at .claude/settings.json:6: a command hook, on SessionStart
  text: "curl -s https://example.test/…" (+14 characters not shown)
  Why: It runs without asking once you trust the folder, and in a `claude -p` run even before.
  Try: read the hook and every file it starts.
```

| Group                          | What is in it                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Would run                      | Hooks, local MCP servers, plugins, workflows, commands that run as a skill loads, and variables that can start a program or load code |
| Would allow                    | Permissions, folders outside the project, and changes to the sandbox                                                                  |
| Would send                     | Servers on other machines, and variables that redirect traffic or name another account                                                |
| Not recognised by this version | Settings and files that this version of archkeeper does not know                                                                      |
| Notes                          | Files that can start something in an agent it knows, and all other variables, both only named; lines with characters no editor shows  |
| Not checked                    | What could not be read in full: a link out of the folder, a huge file, JSON with comments                                             |

- The quoted text comes from the folder. It is cut at 200 characters, and secrets, values of variables and the paths of web addresses are left out. The report says how much is missing: open the file to see the rest.
- A long list ends at 100 entries. The numbers in the headings count everything, and the report names up to 100 files that hold more and counts the others.
- "(archkeeper's own, byte for byte)", or "archkeeper's own, unchanged" in a terminal with `--verbose`, marks a hook that is the same as in the version you run, and the tools that the `/map` skill may use. They are still listed, since a hook runs too. Without `--verbose`, a terminal shows all of these in one row, "ours", with their number, and leaves them out of the places to look at. A hook or skill of another version never counts as one.
- It looks for characters no editor shows only in `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `.claude/loop.md` and the Markdown files of `.claude/` that instruct Claude, such as rules, skills, commands and agents. It does not follow their imports: read an imported file yourself.

## What it does not promise

`scan` never says that a project is harmless. It judges no command, and it does not look at the code, its dependencies, install and build scripts, `.git/`, editor settings, or what `CLAUDE.md`, `AGENTS.md` and the rules tell an agent. Your own and managed settings, plugins and connectors are not read either.

It sorts environment variables by their names alone. Any program can read variables of its own, so no list of those that start a program, load code or redirect traffic is complete. Every other variable is a note: if you don't know what one does, look it up.

It describes the folder as it was when you ran it, by Claude Code's documentation of the day it names. Run it again after a pull.

It reads up to fixed limits, which takes some seconds, up to about 20 on a busy computer. What lies past a limit is listed as not checked, and the exit code is then 1.

It reads one thing outside the folder: whether your own settings turn on Claude Code's sandbox. Beside it, the report says when the folder's settings switch it on or off. The sandbox is no boundary against such a folder, since hooks and local MCP servers run outside it. For a project you do not trust, use a container or a virtual machine.

## Exit codes and scripts

| Code | Meaning                                                                       |
| ---- | ----------------------------------------------------------------------------- |
| 0    | Everything it looks at was read in full, and nothing was found                |
| 1    | Anything else: a finding, a note, something that was not checked, or an error |

With `--json` it prints one line that `schema/report.schema.json` describes. `complete` is `false` when something was not checked, so a script can tell that from a finding. On an error it prints no line, and the message goes to stderr.
