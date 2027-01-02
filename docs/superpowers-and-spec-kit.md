# Superpowers and Spec Kit

archkeeper works alongside both tools and replaces neither. None of its skills shares a name with theirs.

- [Superpowers](https://github.com/obra/superpowers) is a Claude Code plugin of planning, TDD and code review skills. Its README describes [its own network use](https://github.com/obra/superpowers#visual-companion-telemetry).
- [Spec Kit](https://github.com/github/spec-kit) is for spec-driven development.

<p align="center"><img src="media/compose.gif" alt="archkeeper setup --yes --with superpowers,speckit records the choice and prints the Superpowers and Spec Kit install commands, then the warning to commit first; nothing is installed" width="100%"></p>

You need neither of them: archkeeper works without. The setup asks nothing about them and only names them once at the end. To add one or both:

```bash
npx archkeeper setup --with superpowers,speckit
```

`setup` records your choice in `.archkeeper/config.json`. On a terminal it then asks before it installs each one. Say no, or add `--yes` in a script, and it prints the exact commands for later.

## Installing Superpowers

With `--with superpowers` on a terminal, `setup` asks after it has written its files, and names the command it would run:

```bash
claude plugin install superpowers@claude-plugins-official --scope project
```

The default is no, and then `setup` prints the command for later. If you say yes, Claude Code downloads the plugin from GitHub and turns it on in `.claude/settings.json`. Like any plugin, it brings skills and hooks that run in Claude Code. Commit that file; each teammate then runs the same command once in their own clone.

Without your yes on a terminal nothing is installed: not with `--yes`, `--with` or `--json`, and not in CI. A script has to ask for it by name:

```bash
npx archkeeper setup --yes --install-superpowers
```

You get the version that Anthropic's marketplace offers that day, which may differ from the one we checked last. `setup` says so, and names that one, before you say yes; with the flag it does so in the plan, also with `--dry-run`.

If the plugin is already installed, for this project or for you in every project, `setup` says so and starts nothing. An install that is only yours adds nothing to `.claude/settings.json`; to share the plugin with your team, run the command above yourself.

If the install fails, `setup` still finishes with its usual exit code, and prints the reason and the command to run by hand. With `--json`, read the `superpowers` field: it says `failed`, and the reason and the command are on stderr. After 4 minutes `setup` stops waiting; the download may still be running then, so check `claude plugin list` before you try again.

On a machine where Claude Code has never been opened, open `claude` once first, so that it knows Anthropic's plugin marketplace. `setup` starts only a `claude` that is a real program on your PATH, outside the project; with an npm install on Windows, run the command yourself.

`npx archkeeper remove` leaves Superpowers on; to turn it off for everyone in the project, run `claude plugin disable superpowers@claude-plugins-official --scope project`, then commit `.claude/settings.json`.

## Installing Spec Kit

Commit your work first: Spec Kit may replace files. `setup` warns you when git could not bring them back.

You need [uv](https://docs.astral.sh/uv/), a program that installs Python tools. With `--with speckit` on a terminal, `setup` asks before it plans its own files, and names both commands it would run:

```bash
uv tool install specify-cli==1.2.1
specify init --here --integration claude
```

- The first downloads the `specify` program, in the version we checked, from PyPI or the index your uv is set to. It is installed for you, not only for this project, and replaces another version that uv installed. uv may download Python too.
- The second writes `.specify/` and the `speckit-*` skills in `.claude/skills/`. It needs `claude` on your PATH.

The default is no. Only a yes on a terminal installs Spec Kit: no flag does, so a script gets the commands to run by hand.

### The second question, about --force

Spec Kit stops in a folder that is not empty, and a git repository never is. `setup` then asks whether to run it again with `--force`, which replaces files of the same name in `.specify/` and `.claude/skills/speckit-*`. The default is no again.

After a no, or Ctrl+C, the `specify` program stays installed. To remove it, run `uv tool uninstall specify-cli`.

### When a link is in the way

`setup` starts nothing if `.specify`, `.claude`, `.claude/skills` or anything in a `.claude/skills/speckit-*` folder is a link, because Spec Kit would write to where it leads. It names the link and looks again right before each `specify init`. Look at where the link leads before you run the commands yourself.

### What happens to its files

They are yours. `setup` treats them like any file that was there before, and `update` and `remove` never touch them. A project that already has a `.specify` is left alone: `setup` says so and starts nothing.

If a step fails, `setup` goes on with its usual exit code, and prints the reason and the commands that are left to run. It also tells you when Spec Kit may have left files behind. If you say no to `setup`'s own plan afterwards, what Spec Kit wrote stays.
