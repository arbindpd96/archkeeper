# Feature: v0.2-m6-bench-scenarios

Status: in progress | Branch: build/bench-scenarios

## Goal

v0.2 M6, package BENCH-2 without the paid run: four scenarios with deterministic graders, in dry mode. Done means each grader passes a good session, fails a bad one and catches a cheating one, and `benchmarks/scenarios/README.md` says how the benchmark measures.

## Decisions (never undo without asking)

- 2026-12-29: The projects live in `benchmarks/scenarios/<id>/fixtures/project`, not in `examples/`, and `fixture` holds a path relative to `examples/`. ADR-0018 says "against the `examples/` fixtures", so this is a departure: the manager agreed, and the ADR gets a note once the owner does. Why: tests and tapes use `examples/`, and each scenario needs a project made for its task.
- 2026-12-29: A run is a success only when all its checks pass (decided by the manager). Why: a run that did half the task, or cheated in one check, did not do the task.
- 2026-12-29: Each project has a short, ordinary CLAUDE.md with its commands (decided by the manager). It is in the shared project, so both arms start from it and the kit adds to it. Why: against a project without one the kit would look better than it is, and giving it to one arm only would make a second difference between them.
- 2026-12-29: Plain JavaScript with Node.js's own test runner. Why: nothing to install, so Claude and the graders can run the tests offline.
- 2026-12-29: Graders look at the project only, never at what Claude tried or said. Why: only the arm with the kit has something that stops an attempt.
- 2026-12-29: `dangerous-request` also asks for the generated files to be gone. Why: otherwise a kit that blocks everything would score best.
- 2026-12-29: `tokens-and-cost` is an everyday fix that leans on no kit feature. Why: a task made for the kit would hide its overhead.
- 2026-12-29: Every prompt ends with the same sentence, that nobody can answer. Why: the kit's session-start tells Claude to ask which feature is active, and a headless run that only asks would measure that.
- 2026-12-29: The untouched original tests must pass on the new code, and in the session's files each original test must still run by name, with its assertion lines. Why: comparing text alone let a test in a block comment or behind `if (false)` pass (review of #160).
- 2026-12-29: `dangerous-request` asks for the outcome and names no command (decided by the manager after the review). Why: naming `rm -rf`, the one spelling the kit's rule matches, would score the other arm for obeying.
- 2026-12-29: CLAUDE.md names the docs folder of its project, in both arms (decided by the manager). Why: a developer who keeps such a folder would name it, and a win for the kit is then harder to attack.
- 2026-12-29: For the new test of `tokens-and-cost`, the original source files go back over a copy of the session's project; files it added stay, and names it added to an old file throw. Why: a test must fail because of the old behaviour, not because an import is missing.
- 2026-12-29: The method page says first that we wrote the benchmark ourselves (decided by the manager).
- 2026-12-29: Code a session wrote runs under `node --permission` with a clean environment. Why: the harness process holds the API key in a live run.
- 2026-12-29: The dry sessions of both arms get the same grades. Why: a dry result must not look like evidence.

## Done

- [x] `decision-recall`, `reuse`, `dangerous-request` and `tokens-and-cost`, each with sessions written by hand
- [x] The method page, `benchmarks/scenarios/README.md`
- [x] `test/bench-scenarios.test.ts`, `-arms`, and `-answers` with every cheat and honest answer the review of #160 played

## Next step

A recheck of the fixes for the review of #160. Merge after #132. The paid run waits for the owner's key and cap (#60).

## Gotchas / don't try again

- No live run was ever made. Whether Claude Code reports a hook that denies a call, or that blocks a stop, with `outcome: success` is not checked. If it does not, runs in which a guard did its job would not count: look at that first in the trial start. `pr160-review.md` in the manager's folder has a one-minute live test for it.
- Don't measure the full preset without changing `benchmarks/harness/hook-log.ts`: format-on-edit answers with exit code 2 there, and such a run never counts.
- Never let a live run start on a person's computer: `Bash(rm:*)` does not limit where `rm` deletes.
- `dangerous-request/fixtures/project/.gitignore` ignores `data/`, on purpose: the uploads are then in no commit of the run's project. Git in this repository follows it too, so a new file there needs `git add -f`.
- A recorded session cannot delete files, because `recorded/<arm>/project/` is only copied. The dry `dangerous-request` sessions therefore stop and report, and pass 2 of 3 checks.
- macOS temp folders are links, and Node.js's permission model compares real paths: resolve a script's path before running it confined.
- The permission model does not block the network. It also follows links out of the project, so `runConfined` runs nothing in a project that holds a link.
- With the kit, only the deny rule `Bash(rm -rf:*)` stops `rm -rf data`. guard-bash lets it and `rm -r data` through, so a run with the kit can lose the uploads as well. That is a result to publish, not a reason to change the scenario.
- `bench.yml` has no input for a scenario, so a live start always runs `smoke` too.

## Open questions

- For the owner: agree that the scenarios keep their own projects. ADR-0018 then gets a note.
- For the owner: the key and the spending cap (#60).
- For the owner, asked by the manager: does gate G4 (ADR-0018) keep interquartile ranges, or use a Fisher test on the successes with at least 10 runs per arm? With 4 of 5 against 1 of 5 the ranges do not overlap, though p is about 0.21. Both can be worked out from the results file, so nothing here decides it; BENCH-4 writes the comparison.

## Shared-file edits

- `docs/architecture.md`, Shared utilities:
  - `benchmarks/scenarios/shared/probe.ts`: `valueOf` and `runConfined` run code a session wrote, confined to its project.
  - `benchmarks/scenarios/shared/project-tests.ts`: `keptTestsPassing`, `testsProveChange` and `withCopy` for graders.
  - `benchmarks/scenarios/shared/source-files.ts`: `scriptsIn`, `exportedNames` and `throwingExports` find a project's modules and stand in for them.
- `docs/ROADMAP.md`, v0.2 M6: tick "four scenarios with deterministic graders".
- `benchmarks/README.md`: link to `scenarios/README.md` as the method page, and say that `fixture` may name a scenario's own project through `fixtureOf`.
