# Feature: v0.4-plugin-setup

Status: in progress | Branch: feat/plugin-setup

## Goal

Someone who installs the plugin types `/archkeeper:setup`, reads the plan, picks a size, says yes, and has the whole setup. The plugin stays without hooks (ADR-0016).

## Decisions (never undo without asking)

Those without a date are of 2027-01-01:

- The sources of the setup skill, the plugin's README and the icon are in `scripts/plugin/`, not in a module. Why: the npm package ships `modules/` and is close to its limit, and no project ever gets these files.
- The build writes the released version behind every `npx` call in the plugin. Why: the plugin then runs only the program it was released with. The copies in a project stay as they are.
- The setup writes the commands into the project, as `init` does by itself, and not with `--skills plugin`, which it had at first. Why: the others in a team then only pull, and the names stay short (the manager). The person who set it up has the commands twice, and the setup says what to do about it.
- The skill checks git and an earlier setup itself. Why: `init --dry-run` says nothing about git, and `init` with a preset would change a project that is set up.
- Another size than medium gets its own dry run before the question for a yes. Why: the yes is then to the plan that is written.
- CI runs the directory check without `--strict` until `scripts/plugin/icon.png` is there. Why: without the icon `--strict` fails, and an error still turns the job red.
- 2027-01-02: The commands are files in every project, and the plugin has only the setup and the five agents (the owner, ADR-0024). `--skills` and `--offer-plugin` are gone. Why: a team only pulls, the names stay short, and there is one way instead of two.
- 2027-01-02: The module `agents` is gone, but a config may still name it; doctor says that it does nothing (the manager). Why: an error would stop every command in such a project.

## Done

- [x] 2027-01-01: The skill, the README, the exact versions, the new fields, the CI step, tests and documents.
- [x] 2027-01-02: Commands only in the project, the old delivery taken out, INS-16 for an older plugin and INS-20 for a module that is gone.

## Next step

Put the approved icon at `scripts/plugin/icon.png`. Then do the two checks for 0.4.0 in `docs/testing/live-acceptance.md`: the offer leaving the settings, and `/archkeeper:setup`. Take INS-16 out after two releases.

## Gotchas / don't try again

- `plugin/` and `.claude-plugin/` change only with a final release, so this branch does not have the built files.

## Open questions

- Nobody has run the skill in Claude Code yet, nor the install in one line that its check proposes.
- `doctor` looks for the plugin from our own marketplace. Someone who has an older one through their claude.ai account does not hear that it brings the commands twice.
