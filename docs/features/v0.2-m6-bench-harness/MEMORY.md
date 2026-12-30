# Feature: v0.2-m6-bench-harness

Status: in progress | Branch: build/bench-harness

## Goal

v0.2 M6, package BENCH-1: the with-versus-without harness of ADR-0018, in dry mode. Done means `npm run bench` runs a scenario in both arms without a key, a run counts only when the hook log proves the kit was active, and nothing starts past the budget cap.

## Decisions (never undo without asking)

- 2026-12-28: The hook log is the `hook_response` events in Claude Code's own stream, matched on the text the kit's session-start prints. Why: it needs no extra hook in the project, which would change the thing measured, and another tool's hook cannot pass for the kit's.
- 2026-12-28: A run in the arm without the kit does not count when the kit's hook shows up in it. Why: that arm would then measure the kit too.
- 2026-12-28: A run that ends at its own turn or cost limit counts. Why: leaving out the runs that went badly would flatter the arm.
- 2026-12-28: A run starts only while twice its cost limit fits under the cap, and none starts after a run of unknown cost. Why: Claude Code checks `--max-budget-usd` between calls, so a run can end above it.
- 2026-12-28: The arms take turns going first. Why: the second can read what the first put in the prompt cache and would look cheaper.
- 2026-12-28: The live path refuses to start outside a `workflow_dispatch` run in GitHub Actions. Why: ADR-0018, and no one spends money by a mistyped command.
- 2026-12-28: A session gets a short list of variables, an empty home folder and the key; subprocess scrubbing is on. Why: the machine's own settings and secrets must reach neither the session nor the results.
- 2026-12-28: Results hold no transcript text. Why: whether transcripts may be published is the owner's open question B.
- 2026-12-28: `smoke` is a scenario that tests the harness and says nothing about the kit; the four real ones are BENCH-2.
- 2026-12-29: No cap above US$50 is accepted (`MAX_CAP_USD`). PROPOSED for the owner, not approved. Why: the cap is typed by hand, and the review got 1,000,000 accepted.
- 2026-12-29: A session that was killed, ran out of time or exited with an error never counts and is charged twice its cost limit, or its reported cost if higher. The benchmark then goes on, unlike after a session that ended well but named no cost. Why: a killed session may have spent more than its last result says, while a good session without a cost means the stream is not what the harness expects.
- 2026-12-29: One exception: an error exit whose own result says the run reached its turn or cost limit counts, though it is charged the most too. Why: the decision of 2026-12-28 on limits, and the docs do not say how such a run exits. Look at the first real one.
- 2026-12-29: Each run's line is saved before its project is removed. A grader that throws makes the run not count; a line that would hold a secret keeps its numbers only and stops the benchmark. Why: a paid result must not be lost.
- 2026-12-29: The two arms start only as a pair, with money and time left for both. Why: a stop must leave the arms even.
- 2026-12-29: With the kit, any failed hook makes the run not count, and a command or file change needs a guard hook in the log. The guards are not asked for when Claude used no tool they watch. Why: leaving out runs in which Claude did nothing would flatter the kit.
- 2026-12-30: The benchmark stops when, after two pairs or more, one arm has no run that counts. Why: a fault of the setup spoils every run of an arm, and the rest would cost money for nothing. One arm is enough, since hooks that do not start spoil only the runs with the kit.
- 2026-12-30: A benchmark that stopped early ends with exit code 1, so its workflow run is red; its results are kept as before.
- 2026-12-30: The live job installs the package that holds only the program, with `--ignore-scripts`, as the plugin workflow does.

## Done

- [x] The harness in `benchmarks/harness/`, `npm run bench` with its dry mode, live path and `check`
- [x] The `smoke` scenario with sessions written by hand after the documented stream format
- [x] `.github/workflows/bench.yml`
- [x] Tests without network for the cap, the secret scan, the hook-log rule, the graders' interface, the workflow and the package

## Next step

The first review's findings are fixed; have the fixes checked. Merge after 0.1.0 is tagged and make the shared-file edits below in the merge slot. Then BENCH-2 adds the four scenarios.

## Gotchas / don't try again

- No live run was ever made. The stream's shape comes from the Agent SDK reference, read on 2026-12-28; compare the first paid run with it before trusting a result.
- The `smoke` sessions are not recordings of real ones. Replace them with real streams after the first live run.
- On Linux, subprocess scrubbing also runs Bash in its own PID namespace. Nobody checked that GitHub's runners allow it; `smoke` uses no Bash.
- A session in progress when the workflow is cancelled, or one whose grader hangs until the step's limit, leaves no line. Graders in BENCH-2 that run programs need their own timeout.
- `Read` is allowed on any path, and the docs name only subprocesses for the credential scrub. Results hold no transcript, so nothing is published; think of it before publishing transcripts.
- `test/bench-package.test.ts` is the same file as on `build/bench-lightness`, so either branch may merge first.
- `npm run typecheck` sees `benchmarks/` only through the tests that import it; ESLint uses `benchmarks/tsconfig.json`.

## Open questions

- For the owner: is US$50 the right maximum for one start of the workflow? It does not limit how often the workflow is started.
- For the owner: the key, the monthly cap and whether transcripts may be published (question B, #60). `bench.yml` proposes a GitHub environment named `benchmark` that holds the secret `BENCH_ANTHROPIC_API_KEY`, limited to `main` and with a required approval. GitHub creates the environment without protection on the first live run, so set it up before that.

## Shared-file edits

- `docs/architecture.md`, Repository layout: `benchmarks/` becomes active: "With-versus-without harness (`npm run bench`), its scenarios and the Lightness script; not published".
- `docs/architecture.md`, Shared utilities:
  - `benchmarks/harness/runs.ts`: `runBenchmark` runs each scenario in both arms under the cap and writes one JSON line per run.
  - `benchmarks/harness/record.ts`: a run's results line, and `savedLine`, which keeps only the numbers when it would hold a secret.
  - `benchmarks/harness/hook-log.ts`: `invalidReason`, the rule for when a run counts.
  - `benchmarks/harness/budget.ts`, `leaks.ts`, `grading.ts`: the budget cap, the secret scan before publishing, the graders' interface.
  - `benchmarks/harness/project.ts`: `withProject`, a throwaway copy of a fixture with or without the kit.
  - `benchmarks/harness/claude.ts`, `recorded.ts`: the live and the dry session.
- `docs/ROADMAP.md`, v0.2 M6: tick "with-vs-without harness in `benchmarks/`".
- `CONTRIBUTING.md` or AGENTS.md, Commands: `npm run bench`, "Plays the benchmark's recorded sessions; no key, no cost".
