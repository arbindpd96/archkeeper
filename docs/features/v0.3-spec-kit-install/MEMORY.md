# Feature: v0.3-spec-kit-install

Status: in progress | Branch: feat/v0.3-spec-kit-install (on feat/v0.2-integration, #168)

## Goal

v0.3 milestone M3, COMPOSE-2: `init` offers to install Spec Kit and does it only after a clear yes, before it plans its own files. Done means that no process starts without that yes, `--force` needs a second one, a failure never fails `init`, and every CI job is green but Dogfood, which the integration runs.

## Decisions (never undo without asking)

- 2026-12-29: One question for both commands. Why: neither is of use alone, and one question can say what both download, replace and write. `--force` has its own.
- 2026-12-29: The question comes before the plan, not after the apply as for Superpowers. Why: Spec Kit's files are then on disk when the kit reads the project, so they count as the user's without any new field in the lock or the config. A no to the plan afterwards leaves them, and `init` says so.
- 2026-12-29: `init` runs `specify init` without `--force` first and asks about it only after Spec Kit's own refusal. Why: Spec Kit decides whether it is needed, and nothing guesses.
- 2026-12-29: `init` does not answer Spec Kit's own question with a `y` on stdin, though 1.2.1 would take it. Why: that would say yes to a warning the user never saw.
- 2026-12-29: `--install-spec-kit` counts only on a terminal or with `--yes`. Why: a scripted run without `--yes` writes nothing, so it may not install either.
- 2026-12-29: `specify` is taken from the folder `uv tool dir --bin` names, not from PATH. Why: that folder is often not on PATH, and an older `specify` from pipx may come first there. The program must still be outside the project and its repositories.
- 2026-12-29: `uv` and the help run in the home folder; only `specify init` runs in the project. `PYTHONPATH`, `PYTHONHOME` and `PYTHONSTARTUP` are taken out. Why: with `PYTHONPATH=.` Python would load modules the project ships.
- 2026-12-29: A `.specify` of any kind ends the offer. Why: Spec Kit loads Python code of integrations from there, so a cloned project could run its own.
- 2026-12-29: A flag counts as there only when it starts a row of the options table in `specify init --help`. Why: the examples in that help name the flags too.
- 2026-12-29: INS-15 covers both tools. Why: the task says "as it does for Superpowers", but doctor had no such check. It cannot fire for the skills the kit ships today, which `test/compose.test.ts` holds.

## Facts checked on 2026-12-29, at Spec Kit's tag v1.2.1

- Flags, the refusal and its text: https://github.com/github/spec-kit/blob/v1.2.1/src/specify_cli/command_init.py. In a folder that is not empty, `.git` included, it asks; without input it exits 1 and names `--force`. It needs `claude` on PATH or in `~/.claude/local`.
- It writes `.claude/skills/speckit-*/SKILL.md` (ten skills), replacing files of the same name even without `--force`: https://github.com/github/spec-kit/blob/v1.2.1/src/specify_cli/integrations/base.py
- It writes `.specify/`; without `--force` it keeps files that are there: https://github.com/github/spec-kit/blob/v1.2.1/src/specify_cli/shared_infra.py
- It never touches `CLAUDE.md` or `AGENTS.md`; only the agent-context extension does, which `init` does not install: https://github.com/github/spec-kit/blob/v1.2.1/extensions/agent-context/README.md
- uv: `uv tool` ignores the project's own configuration, replaces another version it installed, and fails on a program of that name from elsewhere: https://docs.astral.sh/uv/concepts/configuration-files/ and https://docs.astral.sh/uv/concepts/tools/
- The newest release is 1.5.1. Its flags for `init` are the same. New there: a failed `init` in an existing folder puts its files back. The pin stays at 1.2.1.

## Done

- [x] The question, the flag, the install, the second question, INS-15, tests, the live tape, the docs pages and the changeset.

- [x] 11 guards switched off in two copies, six and five at a time, each caught by a test of its own. Tarball 289.3 kB, up 2.2 kB.

## Next step

The independent security review. Then the maintainer records `compose.gif` in a throwaway VM.

## Shared-file edits

- `README.md`, "Does it send my code anywhere?": after the sentence on Superpowers, add "The same goes for Spec Kit, which uv downloads."
- `README.md`, "Can I use it with Superpowers or Spec Kit?": "Yes. <code>init</code> can install either one, only after you say yes to that. See <a href="docs/superpowers-and-spec-kit.md">Superpowers and Spec Kit</a>."
- `docs/architecture.md`, new rows. `src/cli/compose-program.ts`: starts one program from outside the project for a consented install, with fixed arguments, no shell, no input and a time limit; `startProgram`, `trustedProgram`, `textLines`, `InstallOutcome`. `src/cli/spec-kit.ts`: Spec Kit's own steps, `uv tool install`, the help probe and `specify init`; `specKitFor`, `SpecKit`. `src/cli/init-spec-kit.ts`: the offer before the plan and the second question about `--force`; `offerSpecKit`. `src/core/doctor/overlap-check.ts`: INS-15; `overlapFindings`, `toolWithSkill`.
- `docs/architecture.md`: "INS-01 to INS-14" becomes "INS-01 to INS-15". In the paragraph on processes, the last sentence ends: "and `uv tool install`, `uv tool dir --bin`, `specify init --help` and `specify init` for Spec Kit, of which the first uses the network."
- `docs/decisions.md`: "init installs Spec Kit only after a yes or `--install-spec-kit`, before it plans its own files, and passes `--force` only after a second yes on a terminal | ADR-0008, ADR-0018 | v0.3-spec-kit-install | 2026-12-29".
- `docs/superpowers-and-spec-kit.md`: the GIF's alt text, once the new `compose.gif` is recorded.

## Open questions

- Is `--install-spec-kit` worth keeping? In a script it can finish only in an empty folder, since no flag may stand for `--force`.
