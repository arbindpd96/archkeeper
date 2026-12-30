# Superpowers and Spec Kit

archkeeper works alongside both tools and replaces neither. None of its skills shares a name with theirs.

- [Superpowers](https://github.com/obra/superpowers) is a Claude Code plugin of planning, TDD and code review skills.
- [Spec Kit](https://github.com/github/spec-kit) is for spec-driven development.

<p align="center"><img src="media/compose.gif" alt="archkeeper init --yes --with superpowers,speckit records the choice and prints the Superpowers and Spec Kit install commands, then the warning to commit first; nothing is installed" width="100%"></p>

After the preset, `init` asks whether you want either or both. The default is no. In a script, answer with a flag:

```bash
npx archkeeper init --yes --with superpowers,speckit
```

If you say yes, `init` records your choice in `.archkeeper/config.json`. For Spec Kit it prints the exact install commands, pinned to the version we checked, and you run them.

## Installing Superpowers

If you chose Superpowers on a terminal, `init` asks once more after it has written its files, and names the command it would run:

```bash
claude plugin install superpowers@claude-plugins-official --scope project
```

The default is no, and then `init` prints the command for later. If you say yes, Claude Code downloads the plugin from GitHub and turns it on in `.claude/settings.json`. Like any plugin, it brings skills and hooks that run in Claude Code. Commit that file; each teammate then runs the same command once in their own clone.

`--yes`, `--with`, `--json` and CI never install anything. A script has to ask for it by name:

```bash
npx archkeeper init --yes --install-superpowers
```

You get the version that Anthropic's marketplace offers that day, which may differ from the one we checked last. `init` says so, and names that one, before you say yes; with the flag it does so in the plan, also with `--dry-run`.

If the plugin is already installed, for this project or for you in every project, `init` says so and starts nothing. An install that is only yours adds nothing to `.claude/settings.json`; to share the plugin with your team, run the command above yourself.

If the install fails, `init` still finishes with its usual exit code, and prints the reason and the command to run by hand. With `--json`, read the `superpowers` field: it says `failed`, and the reason and the command are on stderr. After 4 minutes `init` stops waiting; the download may still be running then, so check `claude plugin list` before you try again.

On a machine where Claude Code has never been opened, open `claude` once first, so that it knows Anthropic's plugin marketplace. `init` starts only a `claude` that is a real program on your PATH, outside the project; with an npm install on Windows, run the command yourself.

## Before you run Spec Kit

Commit your work before you run Spec Kit's `specify init`, since it may replace files.
