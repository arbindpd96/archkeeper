---
'archkeeper': minor
---

`doctor` now also works in a project that was never set up: it audits the memory files Claude Code loads there, with the same checks as in an install. New in 0.2.0 are findings for an import of a folder, a binary file or a private file, such as `.aws/config` or a `*.tfstate` file; rule frontmatter that Claude Code ignores, and rule files it never loads; `paths:` outside `.claude/rules/`; a `claudeMdExcludes` pattern that matches the project's own `CLAUDE.md`; likely secrets and hidden characters, neither ever printed; `make` and `just` targets that do not exist; an install command for another package manager; and instruction files that Claude Code loads late or never. The audit writes nothing, makes no network call and starts only git. Exit codes, `--strict` and `--json` are those of `doctor` in an install. A project that lost its config and its lock but still has a folder of the kit is refused as before, and so is a folder inside a project that is set up.
