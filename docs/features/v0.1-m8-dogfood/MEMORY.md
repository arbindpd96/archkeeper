# Feature: v0.1-m8-dogfood

Status: in progress | Branch: chore/v0.1-m8-dogfood

## Goal

v0.1 milestone M8: this repo runs on the setup its own kit generates (#45), and CI fails when it drifts (#46). Done means `doctor` reports zero errors, `update --check` exits 0, `npm run check` passes, and the maintainer has confirmed the hooks in a live Claude Code session.

## Decisions (never undo without asking)

- 2026-12-29: The maintainer runs every step that writes under `.claude/`; the branch holds the rest. Why: the agents' sandbox protects that folder, and it controls what agents may do. The branch is therefore red until the maintainer's commit.
- 2026-12-29: The kit's version of adr, handoff, new-feature, update-map and why replaces the hand-written one, as #45 asks. The rules only the old ones had (the ADR commit message, promoting decisions, the hand-kept Index tables) moved to AGENTS.md. Why: an edited kit skill gets later kit changes as sidecars.
- 2026-12-29: `npm run dogfood` does the migration too, after the kit's skills are in place, so there is no `init` step. Why: `update` creates the lock, adopts skills that match and writes no sidecar, so the maintainer has fewer steps.
- 2026-12-29: The `dogfood` job runs `update --check` and then `scripts/check-dogfood.mjs`, which fails on a `doctor` error and on INS-05. Why: both commands exit 0 on a kit skill or block edited by hand, which a user may do but which is drift here; other warnings pass, as the owner decided for `doctor`.
- 2026-12-29: Every version bump needs `npm run dogfood` in the same commit. Why: the lock and the config's `$schema` name the kit version, so `update --check` exits 1 without it (tried with 0.1.0-rc.0).
- 2026-12-29: The guard-bash fix for variables in `gh api` calls and for variables set to a `.env` file ships on this branch. Why: after this migration a hook change also needs `npm run dogfood`, which only the maintainer can run, so one CI round covers both. Names put together from parts, read at run time or kept in arrays stay a known limit in `docs/guards.md`, since asking about them would also stop ordinary commands.

## Done

- [x] Four rehearsals in throwaway clones, the first before `doctor` merged, the last with `chore/v0.1-pre-rc` merged in
- [x] The old hooks' tests removed, the attribution test pointed at `src/hooks/runtime/bash/guard.ts`
- [x] Config, agent rules, map and ignore files; the `dogfood` job, `npm run dogfood`, CONTRIBUTING

## Next step

The maintainer runs the steps for `.claude/` in Terminal, opens the PR and does the live check in a new Claude Code session. Then tick #45 and #46 in `docs/ROADMAP.md` and set `Status: done`.

## Gotchas / don't try again

- Undo with git, never with `uninstall`: it would also remove the skills and leave no hooks.
- Close every Claude Code session of this checkout before the old hooks go: a running session keeps them registered, and a hook whose file is gone blocks nothing.
- A change to a build tool that alters the hook bundles also needs `npm run dogfood`, so a Dependabot PR for one stays red until the maintainer adds that.

- In the map's Layout table `.archkeeper/` has a row of its own. A path that widens the column changes every row, which conflicts with any other change to that table.

## Open questions

- Several finished features still say `Status: in progress`, so session start only lists names until `/new-feature <name>` picks one.
