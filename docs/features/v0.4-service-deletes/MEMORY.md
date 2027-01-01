# Feature: v0.4-service-deletes

Status: in progress | Branch: feat/ask-before-service-deletes

## Goal

guard-bash asks before a command deletes a database, cloud resources or a container's data, and stays silent on everyday commands of the same programs.

## Decisions (never undo without asking)

All of 2027-01-01:

- It always asks and never refuses. Why: these commands are often wanted. A team that wants a refusal has `denyCommands`.
- The list is one text in `src/hooks/runtime/bash/service-rules.ts`, a line for each kind of program. Why: the same list as nested arrays took 455 bytes more in the bundle, which has a limit of 120,000.
- `--help` as the last word passes. Why: it only shows a text, and Claude looks commands up this way.
- The rule stands before the one for `sudo`. Why: the question then says that data goes, not only that `sudo` is used.
- The everyday commands in `test/hook-guard-bash-services.test.ts` come from the tools' own pages, which the test names.

## Done

- [x] 2027-01-01: The rule, its tests and `docs/guards.md`.
- [x] 2027-01-01: The reading's points, with `gsutil`, `gcloud storage rm` and `mysqladmin drop`.

## Next step

Try it live: a made-up `terraform` on PATH that only prints its words, in normal and in auto mode.

## Open questions

- What the question does in auto mode and in `claude -p` is read in Claude Code's documentation, not tried.
