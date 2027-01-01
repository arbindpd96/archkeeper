# Feature: v0.3-launch-readme

Status: in progress | Branch: docs/v0.3-launch-readme

## Goal

The README a stranger reads at the public launch: what it does for them in 20 seconds, how to start in a minute, the rest as links into `docs/`.

## Decisions (never undo without asking)

- 2026-12-30: The README gives the agents with the team settings, and design tokens with the hint, one line each; their sections, under the names the demo tapes use, are in `docs/features.md`. Why: the owner found the README too long and cluttered, and `npm run demos` accepts a GIF in a linked docs page.
- 2026-12-30: The README says that the effect on Claude's work is not measured yet. Why: no real benchmark run was made. The chart's place is an HTML comment, which no reader sees.
- 2026-12-30: The limits of the guards stay visible, not folded into a question. Why: people must see them before they rely on the guards.
- 2026-12-30 (review): The README says "for any project, with extra rules for TypeScript, JavaScript and Python". Why: `init` works without them too, and a list of languages sends others away.
- 2026-12-30 (review): The links to the three blog posts stay. Why: the owner updates the posts on the day 0.1.0 is out; until then they say that it is not released.
- 2026-12-30 (second reading): The README says that the guards don't see Claude Code's PowerShell tool on Windows. Why: it also says that archkeeper works on Windows, and a reader would take the guards as part of that.
- 2026-12-30 (second reading): `--dry-run` stands beside the first command, and the page says to commit the new files. Why: a stranger wants to look first, and a setup that is not committed helps only one person.
- 2026-12-30 (third reading, replaces two decisions above): One of the three blog posts is linked, how archkeeper works. The owner still has to update it on release day, since it says not to install. On Windows the page says to install Git Bash, and that nobody has tried it in Claude Code there yet. Why: without Git Bash no command is checked, and no live session is on record.
- 2026-12-30 (third reading): The presets table has no row for tokens, and its test is gone. Why: the Lightness table has the same limits, and its own test holds them to `budgets.json`.
- 2026-12-30 (GIFs read screen by screen): The main screens of `doctor`, `lifecycle`, `modules`, `update-merge`, `permissions`, `inspect` and `doctor-audit` stay longer, and `modules` and `permissions` wrap with `fold -s`. Why: up to 22 lines stood for 4 s, and words broke in the middle. The 20 s cap leaves no more.

## Done

- [x] README and `docs/features.md`.
- [x] #210 at 4b3418fa and #212 at 868076dc merged in. The numbers in the Lightness table are those of `feat/v0.3-integration` at 15333ff7, without #210.
- [x] `feat/v0.3-integration` at b5296121 merged in, with the planned last state of 0.2.0. From its README came `git init` before the guided start and the package size; the launch text stays otherwise.
- [x] The open README points of the newcomer test: only rules and notes are called readable text, since the hooks are bundled code; what a preset is; what `inspect` does not check. The long dry run it found is gone from the code: 17 lines, and only `--verbose` prints thousands.
- [x] The last read as a newcomer: ten sentences, and the design hint's numbers in `docs/features.md` as its test holds them.
- [x] The last wave merged in, `feat/v0.3-integration` at d64cc3dd. The Lightness table has its measured numbers: 1,482, 2,229 and 2,479 tokens, and 345.5 kB with this shorter README, which is part of the package (346.9 kB with the old one). The tape tests play the kit as a terminal of 100 columns, since it breaks long lines between words there.

## Next step

The README is merged (#185), and its Lightness table holds for 0.3.1. Open are the GIFs and the chart.

The GIFs: `npm run gifs:pull -- <run-id>` brings all CI GIFs at once. They need not wait: the rule that only fixes go into `main` begins with the public announcement (ADR-0013's note of 2027-01-01). Put the line of a GIF under its heading in the same commit as the GIF, not before, since the page would show a broken picture:

With the CI run, all nine in one commit. `init`, `doctor`, `lifecycle` and `adapters` have their lines already:

- `docs/features.md`, end of "The guided start": `<p align="center"><img src="media/guided.gif" alt="archkeeper init --guided sets the project up and says to open Claude Code and say start; then the four steps Claude will follow" width="100%"></p>`
- `docs/features.md`, end of "Team settings": `<p align="center"><img src="media/team-settings.gif" alt="archkeeper init --skills plugin --offer-plugin names the file to commit, then shows the two entries it wrote" width="100%"></p>`
- `docs/features.md`, "Design tokens", below the list: `<p align="center"><img src="media/design-tokens.gif" alt="archkeeper tokens validate names the line of a mistyped token; tokens import lists what it adds, changes and keeps" width="100%"></p>`
- `docs/inspect.md`, above "What the report says": `<p align="center"><img src="media/inspect.gif" alt="A project brings a hook that calls curl; archkeeper inspect names its file, line and command, and runs nothing" width="100%"></p>`
- `docs/update-and-uninstall.md`, end of "When both changed the same lines": `<p align="center"><img src="media/update-merge.gif" alt="archkeeper update marks a conflict in AGENTS.md; with the marker lines deleted, update --check finds nothing to change" width="100%"></p>`
- `docs/update-and-uninstall.md`, end of "Turn parts on or off": `<p align="center"><img src="media/modules.gif" alt="archkeeper modules lists the parts and which are on; modules disable takes one out, and modules enable brings it back" width="100%"></p>`
- `docs/standards.md`, end of "Linter config": `<p align="center"><img src="media/lint-configs.gif" alt="With an ESLint config there, archkeeper only shows its own settings as a diff; without one, init writes eslint.config.mjs" width="100%"></p>`
- `docs/guards.md`, end of "Permission presets": `<p align="center"><img src="media/permissions.gif" alt="archkeeper init --permissions strict warns that it applies to everyone on the project; then the fifteen commands it asks about" width="100%"></p>`
- `docs/doctor.md`, below `doctor.gif`: `<p align="center"><img src="media/doctor-audit.gif" alt="In a project without archkeeper, doctor finds that CLAUDE.md imports a folder; with one file imported instead, no warning is left" width="100%"></p>`

Each with its own recording by the maintainer. Compare the alt text with what the recording shows:

- `docs/features.md`, "Your project's memory", below the table: `<p align="center"><img src="media/memory.gif" alt="/new-feature writes a feature's goal and next step down; after /compact, Claude says where to go on" width="100%"></p>`
- `docs/features.md`, "Safety and quality", below the table: `<p align="center"><img src="media/guard.gif" alt="Claude is asked to force-push to main, and archkeeper's guard blocks the command before it runs" width="100%"></p>`
- `docs/features.md`, end of "Agents": `<p align="center"><img src="media/agents.gif" alt="The plugin's reviewer names the line that lets in only people over 18, though the goal says 18 and over" width="100%"></p>`
- `docs/features.md`, end of "Hardcoded design values": `<p align="center"><img src="media/hardcoded.gif" alt="Claude writes a button in #3366ff and says that the hook named the token color.brand" width="100%"></p>`

Then `internal: true` of the `tokens` command and of the modules `agents` and `design-system` can become a `demo`. Before the launch: the benchmark chart after the Lightness table.
