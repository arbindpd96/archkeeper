# Feature: v0.3-team-plugin

Status: in progress | Branch: feat/v0.3-team-plugin, against feat/v0.3-integration

## Goal

v0.3 milestone M1, PLUG-3: a project whose skills come from the plugin can offer the plugin to everyone who works on it, with a clear yes, through `extraKnownMarketplaces` and `enabledPlugins` in `.claude/settings.json`.

## Decisions (never undo without asking)

All of 2026-12-30:

- Proposed to the owner: the config key is `offerPlugin`, true or false, and part of config version 2, which is not released yet. Without the key `init` has not asked. A switch to local skills takes it out.
- The texts say that a teammate still runs one install command. Why: Claude Code's docs say that `enabledPlugins` in a repository doesn't install the plugin; only a `-p` or CI run in a trusted folder does.
- The marketplace entry has no `ref`. Why: `main` serves only the last release (ADR-0016). A release cannot name its own commit, a commit as `ref` needs Claude Code 2.1.324, a tag can be moved, and a machine has one marketplace per name, so two projects with different refs would fight over it.
- No `autoUpdate` is written. Why: it is off by default for such a marketplace, and writing it would override the person's own choice.
- Another source under our name in `.claude/settings.json`, a `ref` included, keeps both entries out. Why: switching our plugin on there would switch on the plugin of that source.
- In `.claude/settings.local.json` the same is only reported, and the offer stays. Why: that file is one person's, and their `update` must not take the offer from the team. The install commands are not printed there.
- `additionalMarketplaces` in the project's settings keeps the offer out. Why: Claude Code reads it as the same key and ignores it in a file that has both, so our entry would switch off the user's marketplaces.
- INS-19 warns about another source, also while the skills are local, and only notes an offer that is off.

## Done

- The entries, their ownership, the question, the flags, the warnings, INS-19, the docs, golden trees, and tests with hostile settings.

## Next step

Security review of the PR. Then the owner's live try with a second user account, and the GIF.
