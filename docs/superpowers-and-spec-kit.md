# Superpowers and Spec Kit

archkeeper works alongside both tools and replaces neither. None of its skills shares a name with theirs.

- [Superpowers](https://github.com/obra/superpowers) is a Claude Code plugin of planning, TDD and code review skills.
- [Spec Kit](https://github.com/github/spec-kit) is for spec-driven development.

<p align="center"><img src="media/compose.gif" alt="archkeeper init --yes --with superpowers,speckit records the choice and prints the Superpowers and Spec Kit install commands, then the warning to commit first; nothing is installed" width="100%"></p>

Right after the preset, `init` asks whether you want either or both. The default is no. In a script, answer with a flag:

```bash
npx archkeeper init --yes --with superpowers,speckit
```

If you say yes, `init` records your choice in `.archkeeper/config.json` and prints the exact install commands. Spec Kit's command is pinned to the version we checked. Nothing is installed or downloaded until you run them.

Commit your work before you run Spec Kit's `specify init`, since it may replace files.
