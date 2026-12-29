# Feature: v0.3-m1-plugin

Status: in progress | Branch: feat/v0.3-plugin

## Goal

v0.3 milestone M1, the first two items (PLUG-1): the build writes the Claude Code plugin and its marketplace file from the kit's modules, and CI validates both. It merges after 0.2.0.

## Decisions (never undo without asking)

All of 2026-12-29:

- The plugin carries every skill and agent a module owns, whatever `target` says. Why: ADR-0016 wants the same contents for every user, and every skill has target `project` today, since the CLI writes it too.
- `when` is ignored: a skill for one stack is in the plugin for everyone. Why: the same.
- The files are rendered as `init` renders them, so each one is byte for byte the project's copy, and no skill can ask for more tools in the plugin.
- The build needs no `dist/`: hook bundles read as empty, since no hook reaches the plugin.
- `plugin.json` has the version of `package.json`; the marketplace entry has none. Why: the manifest's wins, and two that differ are a warning, which `--strict` fails.
- Our own check (`scripts/plugin-rules.mjs`) always runs, not only when Claude Code cannot be installed. Why: it holds ADR-0016's rules, which Claude Code's validator does not know.
- CI installs `@anthropic-ai/claude-code-linux-x64` at a fixed version. Why: it holds only the program, so `--ignore-scripts` works; the main package needs its `postinstall`. If the install fails, the job warns and our own check stands; if the validator refuses the plugin, the job fails.
- The workflow has no `paths` filter. Why: a check that a filter leaves out never reports, so `main` could not require it.
- A release is a pull request that changes the version and has the commit `chore(release): vX.Y.Z` of that version. Why: a title can be edited without a new run, and a version change alone is no release.
- `build:plugin` removes `plugin/` only when its manifest has our name. Why: the script takes a folder, and one that holds somebody else's `plugin/` must keep it.

## Facts from the live docs (read 2026-12-29)

- `version` in `plugin.json` pins a plugin with a relative source too: "a manifest that pins "version": "1.0.0" keeps every user on the cached copy until its author changes the string" ([loading](https://code.claude.com/docs/en/plugins/loading)). Without any version, the commit SHA of the installed directory counts.
- `owner/repo` follows the default branch; `owner/repo@ref` pins a branch, a tag or, from Claude Code 2.1.324, a full commit SHA ([marketplace reference](https://code.claude.com/docs/en/plugins/marketplace-reference)).
- Only `name` is required in `plugin.json`, and `name`, `owner.name` and `plugins` in `marketplace.json`; a missing `description` is a warning ([manifest](https://code.claude.com/docs/en/plugins-reference), [marketplaces](https://code.claude.com/docs/en/plugin-marketplaces)).
- In a plugin's agent, `permissionMode`, `hooks`, `mcpServers` and `initialPrompt` are ignored ([components](https://code.claude.com/docs/en/plugins/components)).
- A marketplace's validation does not open the skills of a plugin in another folder, so CI validates `plugin/` as well ([CLI reference](https://code.claude.com/docs/en/plugins/cli-reference)).
- Tried with Claude Code 2.1.358, an empty config folder and no network: `claude plugin validate --strict` passes both, and fails a name with "claude" or "anthropic" as a whole word. For Anthropic's plugin directory it wants a README, where the one at the repository root counts, and suggests an icon.

## Shared-file edits (for whoever merges)

- ADR-0016 and reference §4.1 say that relative-path plugins are not version-pinned. The docs now say the opposite. ADR-0016 can stay as decided: `main` still serves the plugin, and a release still changes both. Proposed note: "2026-12-29: `version` pins relative-path plugins too, so users get a change only with a new version."
- ADR-0016's list of ignored agent fields lacks `initialPrompt`.
- `docs/architecture.md`: `plugin/` is built by `scripts/build-plugin.mjs` and checked by `scripts/plugin-rules.mjs`; `.github/workflows/plugin.yml` and `scripts/check-plugin-changes.mjs` keep it to release pull requests.
- `docs/ROADMAP.md`: tick the first two items of v0.3 M1.
- The ruleset of `main`: require the check `Claude Code plugin` (the owner's step, after the merge).

## Done

- [x] 2026-12-29: The build, our own check, the release guard, the workflow, CODEOWNERS and the release step, with tests.

## Next step

Review and merge after 0.2.0. The first release after that commits `plugin/` and `.claude-plugin/`. Then `--skills local|plugin` (PLUG-2).

## Gotchas / don't try again

- `npm run brand` and Prettier did not know `.claude-plugin/`: a committed marketplace file would have failed the release pull request.

## Open questions

- Nobody has installed the plugin in a live session yet; the roadmap's exit criterion asks for it.
