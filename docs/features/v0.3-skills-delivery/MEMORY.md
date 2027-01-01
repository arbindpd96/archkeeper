# Feature: v0.3-skills-delivery

Status: done, merged into v0.3 (#185) | Branch: feat/v0.3-skills-delivery, against feat/v0.2-integration

## Goal

v0.3 milestone M1, skill delivery (PLUG-2): `init --skills local|plugin` takes the kit's skills from the project or from the Claude Code plugin (ADR-0016), `doctor` flags a skill that is there twice, and the skills work for someone who has only the plugin.

## Decisions (never undo without asking)

All of 2026-12-29:

- Proposed to the owner: the config key is `skills`, with the values `local` and `plugin`; without the key it means `local`. Why: the names are the flag's, and a config of 0.1.0 stays valid.
- Proposed to the owner: the config goes to version 2 only in a project that uses the plugin; `local` has no key and version 1, also after a switch back. Why: an older kit would ignore the key and write the skills back, so it has to refuse such a project, but colleagues of every other project are not shut out. It replaces "version 2 for everyone" of the same day, after the security review.
- `doctor` and `init` say when the config needs the plugin and Claude Code's record lacks it; `doctor` also when it is older than the kit. Without `claude` on PATH doctor is silent. Why: `doctor --strict` would fail on every CI machine.
- INS-16 names the repository the plugin should come from, and does not read `known_marketplaces.json`. Why: Claude Code's docs name that file's fields, but show no example of its shape.
- A skill the user deleted before a switch is not recorded in `removed[]`, so switching back writes it again. Why: after a run that was killed halfway, all copies look deleted by the user, and none would come back.
- `init` asks nobody: the flag decides, else the config. Changing the config and running `update` does the same.
- `init` may take out skill copies, which it otherwise leaves to `update`. Only a path that a module of the catalog writes, in `.claude/skills/` or `.agents/skills/`, and only while its text is what the kit wrote. Why: the lock is untrusted, so it alone never says what may go.
- None of these removals goes into `removed[]`. Why: they follow the config, not a deletion by the user, so switching back writes the copies again.
- Project texts name a skill with `{{skills.prefix}}`, and the hooks read the config for it. The skills' own texts name both forms instead. Why: their bytes have to be equal in the project and in the plugin.
- `docs/architecture.md` in a project is create-only, so a map written before a switch keeps the old names.
- INS-16 is a warning marked `(local)`. Why: it depends on what this machine has installed. The number leaves INS-15 to the overlap check of #175, as docs/ROADMAP.md has it.
- A record of plugins that cannot be read counts as "not installed", as for Superpowers.
- `update` names `/<plugin>:resolve` on a conflict when the plugin brings the skills.

## If the plugin is ever split in two (0.3.0 has one)

The skills' plugin would need a name of its own. These use `pluginName` for the skills today:

- `src/core/skill-delivery.ts`: `skillValues`, `skillsPluginId`
- `src/core/doctor/skill-copies.ts`, `src/cli/init-skills.ts`, `src/cli/update-conflicts.ts` and `skillCommand` in `src/hooks/runtime/options.ts`
- the texts `skill-handoff.md` and `skill-why.md`
- `scripts/build-plugin.mjs` and `scripts/plugin-rules.mjs`, which would build and check two plugins

## Shared-file edits (for whoever merges)

- ADR-0014, proposed note: "2026-12-29: config version 2 adds `skills`, and only a project with `skills: "plugin"` has it. Without the key the skills are local and the version stays 1; a switch back takes the key out and returns to 1, the one case where a version goes down. A later format is for every project."
- `docs/ROADMAP.md`: tick "skill delivery" in v0.3 M1.
- #181 (guided fixes) adds the skill `/doctor-fix`. Its texts in `fix` and `doctor` have to name it with the prefix, and its count joins the lists in `test/skill-duplicates.test.ts`.
- `npm run dogfood` is not run here, so the Dogfood check is red. This repository's config stays at version 1.

## Done

- [x] 2026-12-29: The skills' own texts, `--skills`, switching both ways, INS-16 and the plugin's commands, with golden trees for both forms.
- [x] 2026-12-29: `plugin.tape` as a live tape, not recorded.
- [x] 2026-12-29: The independent security review (pass after fixes), and its fixes, in `test/skill-switch.test.ts` and `test/skill-duplicates.test.ts`.

## Next step

Only `plugin.gif`, a live recording, is open. In the live acceptance of 2026-12-31 the plugin's `why` skill cited an ADR by its path (#275). The first printed command, which adds the marketplace, is not on record as run: there, the project's settings had already added it.

## Gotchas / don't try again

- A list of skills written by hand in a test missed `resolve`. `test/skill-delivery.test.ts` takes the list from the manifests.

## Open questions

- Does `claude plugin install --scope project` write a record that names the project the way `coversProject` reads it? Known only from Superpowers' record.
- A file the kit still writes has the older form of a gap closed here: when the user deletes the sidecar beside a skill of their own, the next `update` records the kit's version as its base (`kitFile` in `src/core/file-plan.ts`). Keeping `base: null` there would offer the sidecar again on every run, so it needs a field of its own in the lock.
