# Feature: v0.2-doctor-corpus

Status: in progress | Branch: feat/v0.2-doctor-corpus (stacked on feat/v0.2-doctor-heuristics, #147)

## Goal

v0.2 milestone M2, the weekly corpus job (package DOC-4). Done means `doctor`'s audit runs every week on about 25 public repositories at pinned commits, and a crash or a slow run is seen before a user meets it.

## Decisions (never undo without asking)

- 2026-12-29: `scripts/corpus.json` holds the list and the limits. Each entry has a name, a github.com address, a full commit, the licence and why it was chosen. A new pin is an edit there. Why: one file for the owner to approve.
- 2026-12-29: git gets no config but the script's own, an empty template and a throwaway home. So no hook, filter program, credential helper or submodule can run, and no lazy fetch happens. Redirects are refused, so a renamed repository shows up as "not checked".
- 2026-12-29: the number and size of the files are read from the commit before any file is written.
- 2026-12-29: `doctor` runs under Node.js's permission model with no write allowed, a throwaway home, and only PATH and the temp and system folders as environment. The model does not cover git, the one program an audit starts.
- 2026-12-29: a repository that has the kit's state folder is left out. Why: `doctor` would check an install there and run its hooks' self-tests.
- 2026-12-29: the run fails on a crash, on a slow run (over 10 s, stopped at 60 s), and when nothing could be checked. A finding never fails it, nor does a single repository that could not be fetched; the summary names it.
- 2026-12-29: the summary holds names from the list, results, times and counts per check ID. No text of a repository gets in; an ID that does not look like one counts as a crash. `--reports <folder>` writes the findings to files, for reading on one's own machine. Nothing is ever posted to a project.

## Done

- [x] `scripts/corpus.mjs`, `scripts/corpus-fetch.mjs`, `scripts/corpus.json`, `.github/workflows/corpus.yml` and their tests.
- [x] With the guards taken out at once in a copy, 7 of 27 tests failed, at least one for each guard.
- [x] Run on five on macOS: claude-code-action, pydantic-ai, biome, react and prometheus. No crash, no error, no warning, 8 notes, 0.2 to 1.4 s each.

## What the five showed

- **False alarm, MEM-34 on react**: "no memory file names a command that checks a change". Its settings have a SessionStart hook that loads `.claude/instructions.md`, which names them. A fix for `check-command-heuristic.ts`: stay quiet where the project's settings have a SessionStart hook.
- MEM-13 speaks in all five, also for 90 tokens in react. True, but of no use for a small file.
- MEM-31 names `base-action/CLAUDE.md` and `compiler/CLAUDE.md`. True; the folders are parts with instructions of their own, so there is nothing to do.

## Next step

The owner approves the list. After #147 is on `main`: point the PR at `main`, make the shared-file edits below in one last commit, merge, and start the workflow once by hand (GitHub offers that only for a workflow on `main`).

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`, rows for the scripts:
  - `scripts/corpus.mjs`: runs the built `doctor` read-only on each repository of `scripts/corpus.json` and prints counts per check; `--only`, `--reports`.
  - `scripts/corpus-fetch.mjs`: `fetchRepository`: one pinned commit, shallow, within time and size limits, running nothing of it.
- `docs/architecture.md`, the CI section: the weekly `corpus.yml`, which is no required check.
- `docs/ROADMAP.md`, for the manager: the second half of the `--badge` item in M2.

## Gotchas / don't try again

- With all inherited git config dropped, a fetch behind a proxy that asks for a password failed ("Proxy CONNECT aborted"), as in Claude Code's sandbox. `http.proxyAuthMethod=basic` fixes it and changes nothing without such a proxy.
- git has no size limit for a fetch, so the script watches the pack grow and stops git. It may overshoot by what arrives in 200 ms.

## Open questions

For the owner:

- Is the list fine (launch plan, owner item 15)? 25 projects: 20 with a CLAUDE.md or AGENTS.md at the root, 5 without. Only the five above were run; for airflow, material-ui, aspire, deno and langchain the size was read from GitHub, at most 41,701 files and 277 MB, well within the limits.
- Is over 10 s the right line for "slow"? The slowest of the five took 1.4 s here.
