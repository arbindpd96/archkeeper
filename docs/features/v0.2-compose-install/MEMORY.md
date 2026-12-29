# Feature: v0.2-compose-install

Status: in progress | Branch: feat/v0.2-compose-install

## Goal

v0.2 milestone M5, COMPOSE-1: `init` offers to install Superpowers and does it only after a clear yes. Done means that no process starts without that yes, a failure never fails `init`, and every CI job is green. The PR stays a draft until 0.1.0 is tagged.

## Decisions (never undo without asking)

- 2026-12-29: The question comes after init has written its files. Why: the install changes `.claude/settings.json` too, so before the apply it would trip init's stale check, and a failure there could stop the apply.
- 2026-12-29: `--install-superpowers` is the only yes without a terminal; `--yes`, `--with` and `--json` are none. It also records the choice. Why: a script that already passes `--yes --with superpowers` must not start downloading after an upgrade.
- 2026-12-29: The question comes only in the run that chose Superpowers. A `compose` that the config brought prints the command, as in v0.1. Why: someone else may have committed it.
- 2026-12-29: The program and its arguments are constants in `src/cli/compose-install.ts`, and a test holds them equal to the command in `modules/compose.json` that init shows. No `-y` is passed. Why: Claude Code asks for `-y` only when a marketplace entry wants to run a command of its own, which our yes did not cover; without it the install is refused and init prints the command.
- 2026-12-29: `claude` is found as doctor finds it: on PATH, outside the project, the repositories around it and every `node_modules`. It runs in the project, since `--scope project` means the current folder.
- 2026-12-29: "Already installed" is read from Claude Code's `plugins/installed_plugins.json`, not from `enabledPlugins`. Why: the project's setting says that the team wants the plugin, not that this machine has it, and asking `claude plugin list` would start a process without a yes. The docs name the file and its fields but promise no format, so anything unexpected counts as not installed; `claude` then says so itself and exits 0.
- 2026-12-29: The time limit is 4 minutes. Why: Claude Code gives one clone 2 minutes, and an install may need the marketplace's and the plugin's.

## Facts checked on 2026-12-29

- `claude plugin install <plugin> --scope project`: writes `enabledPlugins` in `.claude/settings.json`; installs most plugins without a prompt; exits 0 when it is installed already. https://code.claude.com/docs/en/plugins/cli-reference
- The official marketplace is registered the first time an interactive session starts, so a machine without one needs `claude plugin marketplace add anthropics/claude-plugins-official` first. Each teammate runs the install once per clone. https://code.claude.com/docs/en/discover-plugins
- `installed_plugins.json` records each install with its `scope`, `installPath` and `version`; `CLAUDE_CONFIG_DIR` moves the plugins folder. https://code.claude.com/docs/en/plugins/loading and https://code.claude.com/docs/en/claude-directory
- Not documented: the record's `projectPath`, and what an install prints offline without a cached marketplace.

## Done

- [x] The question, the flag, the install, the already-installed check, tests, the live tape, the docs page and the changeset.

## Next step

An independent review and a security review. After 0.1.0 is tagged, #129, #122, #124 and #126 merge first; then merge `origin/main`, apply the shared-file edits below, and the maintainer records `compose.gif` in a throwaway VM.

## Shared-file edits

- `docs/architecture.md`, a row for `src/cli/compose-install.ts`: "Offers to install Superpowers once init has written its files (ADR-0008, ADR-0018): after a yes on a terminal in the run that chose it, or `--install-superpowers`; reads Claude Code's install record first, then runs the one fixed `claude plugin install` with a time limit; a failure is one warning". Exports `claudePlugins`, `offerSuperpowers`, `ClaudePlugins`, `InstallOutcome`.
- `docs/architecture.md`, the row of `init-compose.ts`: drop "print-only in v0.1" and "nothing runs". In the paragraph on processes, the last sentence becomes: "After a yes of its own, `init` also starts `claude plugin install` for Superpowers, which uses the network; Spec Kit's commands are only printed."
- `docs/decisions.md`: "init installs Superpowers only after a second yes or `--install-superpowers`, after its own files are written; a failure is a warning | ADR-0008, ADR-0018 | v0.2-compose-install | 2026-12-29".
- `docs/superpowers-and-spec-kit.md`: the GIF's alt text, once the new `compose.gif` is recorded.

## Open questions

- The install gets the version that Anthropic's marketplace pins that day, not the 7.0.0 that `modules/compose.json` records as known good: `claude plugin install` takes no version. ADR-0008 asks for pinned known-good versions. Accept this for Superpowers?
