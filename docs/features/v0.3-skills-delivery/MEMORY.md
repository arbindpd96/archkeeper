# Feature: v0.3-skills-delivery

Status: in progress | Branch: feat/v0.3-skills-delivery, against feat/v0.2-integration

## Goal

v0.3 milestone M1, skill delivery (PLUG-2): `init --skills local|plugin` takes the kit's skills from the project or from the Claude Code plugin (ADR-0016), `doctor` flags a skill that is there twice, and the skills work for someone who has only the plugin.

## Decisions (never undo without asking)

All of 2026-12-29:

- Proposed to the owner: the config key is `skills`, with the values `local` and `plugin`; without the key it means `local`. Why: the names are the flag's, and a config of 0.1.0 stays valid.
- Proposed to the owner: the config goes to version 2, with a step that changes no key. Why: ADR-0014 gives every schema change a new version, and an older kit would ignore the key and write the skills back.
- `init` asks nobody: the flag decides, else the config. Changing the config and running `update` does the same.
- `init` may take out skill copies, which it otherwise leaves to `update`. Only a path that a module of the catalog writes, in `.claude/skills/` or `.agents/skills/`, and only while its text is what the kit wrote. Why: the lock is untrusted, so it alone never says what may go.
- None of these removals goes into `removed[]`. Why: they follow the config, not a deletion by the user, so switching back writes the copies again.
- Project texts name a skill with `{{skills.prefix}}`, and the hooks read the config for it. The skills' own texts name both forms instead. Why: their bytes have to be equal in the project and in the plugin.
- `docs/architecture.md` in a project is create-only, so a map written before a switch keeps the old names.
- INS-16 is a warning marked `(local)`. Why: it depends on what this machine has installed. The number leaves INS-15 to the overlap check of #175, as docs/ROADMAP.md has it.
- A record of plugins that cannot be read counts as "not installed", as for Superpowers.
- `update` names `/<plugin>:resolve` on a conflict when the plugin brings the skills.

## If the plugin is split in two (still open in ADR-0016)

The skills' plugin would need a name of its own. These use `pluginName` for the skills today:

- `src/core/skill-delivery.ts`: `skillValues`, `skillsPluginId`
- `src/core/doctor/skill-copies.ts`, `src/cli/init-skills.ts`, `src/cli/update-conflicts.ts` and `skillCommand` in `src/hooks/runtime/options.ts`
- the texts `skill-handoff.md` and `skill-why.md`
- `scripts/build-plugin.mjs` and `scripts/plugin-rules.mjs`, which would build and check two plugins

## Shared-file edits (for whoever merges)

- ADR-0014, proposed note: "2026-12-29: config version 2 adds `skills` (`local` or `plugin`, `local` without it)."
- `docs/ROADMAP.md`: tick "skill delivery" in v0.3 M1.
- #181 (guided fixes) adds the skill `/doctor-fix`. Its texts in `fix` and `doctor` have to name it with the prefix, and its count joins the lists in `test/skill-duplicates.test.ts`.
- `npm run dogfood` moves this repository's config to version 2. Not run here, so the Dogfood check is red.

## Done

- [x] 2026-12-29: The skills' own texts, `--skills`, switching both ways, INS-16 and the plugin's commands, with golden trees for both forms.
- [x] 2026-12-29: `plugin.tape` as a live tape, not recorded.

## Next step

The independent security review, since this removes files in users' projects.

## Live check for the owner

`docs/testing/live-acceptance.md`, "Check the plugin", steps 1 to 5. Nobody has run the two printed commands yet, and `plugin.tape` waits on texts of Claude Code that nobody has seen.

## Gotchas / don't try again

- A list of skills written by hand in a test missed `resolve`. `test/skill-delivery.test.ts` takes the list from the manifests.

## Open questions

- Does `claude plugin install --scope project` write a record that names the project the way `coversProject` reads it? Known only from Superpowers' record.
- `uninstall` leaves the plugin installed and does not say so.
