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
- A prerelease leaves `plugin/` and `.claude-plugin/` unchanged, and the job accepts that and refuses a prerelease that changes them (decided by the manager). Why: `main` is the plugin's only channel, so a candidate there would reach every user; npm's `next` tag has no counterpart.
- `agentProblems` is in `src/core/agent-rules.ts`, next to `skillProblems`, and our own check runs both on the build. Why: Claude Code's strict validator accepts an agent without `tools`, which gets every tool, and `bypassPermissions`. The rules are those of #163 at 8ce62c8.
- A skill with any code fence opened with `!` is refused, not only the one form the docs give. Why: a load-time command is forbidden (ADR-0016), the validator accepts it, and no skill of the kit needs such a fence.
- `--check` accepts only regular files, with no link on the way. Why: Claude Code refuses a path that leaves the plugin through a link.
- `build:plugin` removes `plugin/` only when its manifest has our name. Why: the script takes a folder, and one that holds somebody else's `plugin/` must keep it.

Of 2026-12-30:

- The release workflow compares the plugin of a final release with its build too, before it packs. Why: npm and the plugin then get the same release from the tagged commit.
- A pull request that changes the version to a final one needs that version's release commit, whether or not it changes the plugin. The version is compared with where the branch left its base, so merging a released `main` is no release.
- A final release fails when Claude Code could not be installed to validate it; any other pull request only gets the warning. This narrows the decision of 2026-12-29 above.

## Facts from the live docs (read 2026-12-29)

- `version` in `plugin.json` pins a plugin with a relative source too: "a manifest that pins "version": "1.0.0" keeps every user on the cached copy until its author changes the string" ([loading](https://code.claude.com/docs/en/plugins/loading)). Without any version, the commit SHA of the installed directory counts.
- `owner/repo` follows the default branch; `owner/repo@ref` pins a branch, a tag or, from Claude Code 2.1.324, a full commit SHA ([marketplace reference](https://code.claude.com/docs/en/plugins/marketplace-reference)).
- Only `name` is required in `plugin.json`, and `name`, `owner.name` and `plugins` in `marketplace.json`; a missing `description` is a warning ([manifest](https://code.claude.com/docs/en/plugins-reference), [marketplaces](https://code.claude.com/docs/en/plugin-marketplaces)).
- In a plugin's agent, `permissionMode`, `hooks`, `mcpServers` and `initialPrompt` are ignored ([components](https://code.claude.com/docs/en/plugins/components)).
- A marketplace's validation does not open the skills of a plugin in another folder, so CI validates `plugin/` as well ([CLI reference](https://code.claude.com/docs/en/plugins/cli-reference)).
- Auto-update is off by default for most marketplaces that are not Anthropic's ([loading](https://code.claude.com/docs/en/plugins/loading)).
- A skill runs commands when it loads through the inline form `` !`cmd` `` and through a fence opened with three backticks and `!` ([skills](https://code.claude.com/docs/en/skills)).
- Tried with Claude Code 2.1.358, an empty config folder and no network: `claude plugin validate --strict` passes both, and fails a name with "claude" or "anthropic" as a whole word. For Anthropic's plugin directory it wants a README, where the one at the repository root counts, and suggests an icon.

## Shared-file edits (for whoever merges)

- ADR-0016 and reference §4.1 say that relative-path plugins are not version-pinned. The docs now say the opposite. ADR-0016 can stay as decided: `main` still serves the plugin, and a release still changes both. Proposed note: "2026-12-29: `version` pins relative-path plugins too, so users get a change only with a new version."
- ADR-0016's list of ignored agent fields lacks `initialPrompt`, and its rule on load-time commands names only the inline form. Proposed note: "2026-12-29: the rule covers the fenced form too, and a prerelease leaves `plugin/` as it is."
- `docs/architecture.md`: `plugin/` is built by `scripts/build-plugin.mjs` and checked by `scripts/plugin-rules.mjs`; `.github/workflows/plugin.yml` and `scripts/check-plugin-changes.mjs` keep it to final releases; `src/core/agent-rules.ts` holds the frontmatter rules for agents.
- Merging with #163: `test/static-rules.ts` conflicts, since both change `agentProblems`. Take this branch's file; it re-exports `agentProblems` and `agentTools`, so the tests of #163 stay as they are.
- `docs/ROADMAP.md`: tick the first two items of v0.3 M1.
- The ruleset of `main`: require the check `Claude Code plugin` (the owner's step, after the merge).

## Done

- [x] 2026-12-29: The build, our own check, the release guard, the workflow, CODEOWNERS and the release step, with tests.
- [x] 2026-12-29: The review's points 1 to 5 and its small ones; point 6 is step 1 of PLUG-2 below.

## Next step

Merge after 0.2.0. The first final release after that commits `plugin/` and `.claude-plugin/`. Then PLUG-2, which starts with step 1, before that release:

1. Make the skills work for a user who has only the plugin. The plugin's bytes equal the project's, so the fix belongs in the skills' own texts under `modules/`:
   - `adr` copies `docs/adr/0000-template.md` and adds a row to `docs/decisions.md`, and has no way on when they are missing. `new-feature` has such a fallback for its template.
   - `new-feature` writes `.archkeeper/local/active-feature`, which only `init` puts in `.gitignore`, so without it the file can be committed.
   - `why` offers `/adr` and `handoff` offers `/new-feature`; in the plugin they are `/archkeeper:adr` and `/archkeeper:new-feature`.
2. `--skills local|plugin`, with the `doctor` check for duplicate copies.

## Gotchas / don't try again

- `npm run brand` and Prettier did not know `.claude-plugin/`: a committed marketplace file would have failed the release pull request.

## Open questions

- One plugin or two? ADR-0016 leaves it to v0.3 M1 whether the skills move into a plugin of their own, so that the agents can be installed alone. The owner decides before the first release with a plugin: a published plugin is hard to rename or split.
- Nobody has installed the plugin in a live session yet; the roadmap's exit criterion asks for it, and `docs/testing/live-acceptance.md` now has the steps.
