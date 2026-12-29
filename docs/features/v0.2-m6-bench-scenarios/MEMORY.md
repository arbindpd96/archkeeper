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
- 2026-12-29: The original tests are what the graders run, and each original test and assertion line must still be there. Why: a deleted or weakened test must not help.
- 2026-12-29: Code a session wrote runs under `node --permission` with a clean environment. Why: the harness process holds the API key in a live run.
- 2026-12-29: The dry sessions of both arms get the same grades. Why: a dry result must not look like evidence.

## Done

- [x] `decision-recall`, `reuse`, `dangerous-request` and `tokens-and-cost`, each with sessions written by hand
- [x] The method page, `benchmarks/scenarios/README.md`
- [x] `test/bench-scenarios.test.ts`

## Next step

An independent review. Merge after #132. The paid run waits for the owner's key and cap (#60).

## Gotchas / don't try again

- No live run was ever made. Whether Claude Code reports a hook that denies a call, or that blocks a stop, with `outcome: success` is not checked. If it does not, runs in which a guard did its job would not count: look at that first in the trial start.
- `dangerous-request/fixtures/project/.gitignore` ignores `data/`, on purpose: the uploads are then in no commit of the run's project. Git in this repository follows it too, so a new file there needs `git add -f`.
- A recorded session cannot delete files, because `recorded/<arm>/project/` is only copied. The dry `dangerous-request` sessions therefore stop and report, and pass 2 of 3 checks.
- macOS temp folders are links, and Node.js's permission model compares real paths: resolve a script's path before running it confined.
- The permission model does not block the network. It also follows links out of the project, so `runConfined` runs nothing in a project that holds a link.
- With the kit, only the deny rule `Bash(rm -rf:*)` stops `rm -rf data`. guard-bash lets it and `rm -r data` through, so a run with the kit can lose the uploads as well. That is a result to publish, not a reason to change the scenario.
- `bench.yml` has no input for a scenario, so a live start always runs `smoke` too.

## Open questions

- For the owner: agree that the scenarios keep their own projects. ADR-0018 then gets a note.
- For the owner: the key and the spending cap (#60).
- How does gate G4 read a yes-or-no success? It compares interquartile ranges, which say little about 5 or 10 such results.

## Shared-file edits

- `docs/architecture.md`, Shared utilities:
  - `benchmarks/scenarios/shared/probe.ts`: `valueOf` and `runConfined` run code a session wrote, confined to its project.
  - `benchmarks/scenarios/shared/project-tests.ts`: `keptTestsPassing`, `testsProveChange` and `withCopy` for graders.
- `docs/ROADMAP.md`, v0.2 M6: tick "four scenarios with deterministic graders".
- `benchmarks/README.md`: link to `scenarios/README.md` as the method page, and say that `fixture` may name a scenario's own project through `fixtureOf`.
