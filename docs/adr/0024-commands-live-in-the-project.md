# ADR-0024: The kit's commands always live in the project

- Status: accepted
- Date: 2027-01-01
- Deciders: arbindpd96 (owner)
- Supersedes: [ADR-0016](0016-delivery-split.md), in part: the choice `--skills local|plugin`, the kit's skills in the plugin, and the offer of the plugin in a team's settings. Also one sentence of [ADR-0019](0019-guided-fixes.md): that the plugin carries the skill for guided fixes too. The rest of both stands.

## Context

The kit's commands, such as `/why`, are skills: one folder each, with a `SKILL.md` file. Since 0.3.0 a project can get them in two ways:

- **From the project,** the default. `init` writes them into `.claude/skills/`, and the project commits them.
- **From the Claude Code plugin,** with `init --skills plugin`. Each person installs the plugin. `--offer-plugin` also writes two entries into the project's `.claude/settings.json`, so that Claude Code knows the plugin for everybody on the team.

The plugin also carries five agents, helpers that Claude can hand a task to: planner, reviewer, security-reviewer, tester and docs.

|                                    | From the project                                                      | From the plugin                                                                        |
| ---------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Who has them                       | everybody, after a pull                                               | each person who installed the plugin                                                   |
| Name                               | `/why`                                                                | `/archkeeper:why`                                                                      |
| Version                            | the one in git, the same for the team, changed by a reviewed `update` | the last release on the day each person installed or updated; no version can be pinned |
| Whom a team trusts                 | what is in its own repository                                         | whoever controls the kit's repository                                                  |
| Other coding agents, such as Codex | can read the same skills                                              | cannot load the plugin                                                                 |

Two ways also cost something in every project. Each text and each hook that names a command has to ask which name is right, and `doctor` has to look for commands that a person has twice.

The choice came with 0.3.0, a few days ago, and the kit has not been announced. Hardly a project can have made it, so now is the cheapest time to take it back. We cannot count those projects, since the kit reports nothing ([ADR-0018](0018-offline-no-telemetry.md)).

## Decision

**The commands always live in the project.** `init` and `update` write them, as they do by default today. `--skills`, `--offer-plugin` and `--no-offer-plugin` go, and so do the questions behind them.

**The plugin does the setup and brings the five agents.** It holds `/archkeeper:setup`, which sets a project up from inside Claude Code, and never a command that the project has.

**The kit no longer offers the plugin in a team's settings.** Whoever wants the agents installs the plugin themselves.

The owner decided the first two points. The third follows from them and was decided by the maintainer's agents on the same day; the owner was told.

**What stays from ADR-0016:**

- The plugin ships no hooks, settings, MCP servers or instruction files. Protection never depends on it.
- It comes only from the marketplace in the kit's own repository.
- It is built from the module sources, and changes only in release pull requests.

**A project that chose the plugin before** gets every command back with its next `update`, which:

- writes the commands into the project, and says so once, in the list of changes that `update` shows before it writes;
- takes the kit's own two entries out of `.claude/settings.json`; an entry that somebody added or changed stays;
- leaves a command file that somebody changed as it is.

A config that still has `skills` or `offerPlugin` is read without an error, and `update` takes both keys out.

This is planned for 0.4.0. Until it ships, `--skills` and `--offer-plugin` work as `docs/plugin.md` says.

## Consequences

- A team has the commands after a pull, in one version and under one short name. Other coding agents, such as Codex, can read them too.
- The code for the second way goes, and the tarball gets about 4 kB smaller (an estimate).
- **The plugin alone gives no commands any more.** Without a setup, a person has `/archkeeper:setup` and the agents.
- **The kit's command folders are always in the repository.** Nobody can keep them out by choosing the plugin.
- **New command texts arrive with `update`,** not with an update of the plugin.
- **In a team that was offered the plugin, the agents go off.** When the two entries leave the settings, Claude Code switches the plugin off for everybody who installed it with `--scope project`. They install it again if they want the agents. `update` has to say this when it takes the entries out.
- Somebody who updates the plugin before their project has no commands until the project's `update` ran.
- Somebody with an older plugin and an updated project has each command twice. For two releases `doctor` says so and names the fix: update the plugin.

## Alternatives considered

- **Keep both ways.** Every text, hook and check goes on handling two names, for a choice that gives a team less than the default does.
- **Commands only from the plugin.** Each person would have to install it, no version could be pinned, and other coding agents would have none.
- **Keep the offer in a team's settings, for the agents.** It writes into a shared file and makes the team trust a source without a pinned version, for five helpers that one person can install with a line of their own.
