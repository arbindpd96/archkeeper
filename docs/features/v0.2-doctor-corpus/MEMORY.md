# Feature: v0.2-doctor-corpus

Status: in progress | Branch: feat/v0.2-doctor-corpus (stacked on feat/v0.2-doctor-heuristics, #147)

## Goal

v0.2 milestone M2, the weekly corpus job (package DOC-4). Done means `doctor`'s audit runs every week on about 25 public repositories at pinned commits, and a crash or a slow run is seen before a user meets it.

## Decisions (never undo without asking)

- 2026-12-29: `scripts/corpus.json` holds the list and the limits. Each entry has a name, a github.com address, a full commit, the licence and why it was chosen. A new pin is an edit there. Why: one file for the owner to approve.
- 2026-12-30: The owner approved `scripts/corpus.json`: 25 public repositories at pinned commits, 20 with memory files and 5 without. The manager may replace single entries without asking again, by the same rules: a widely used public project, an open licence, read only, nothing posted to it.
- 2026-12-29: git gets no config but the script's own, an empty template and a throwaway home. So no hook, filter program, credential helper or submodule can run, and no lazy fetch happens. No password helper starts, not even the one the user's `SSH_ASKPASS` names. Redirects are refused.
- 2026-12-29 (review): a renamed repository is accepted. Why: GitHub serves it under the old address without a redirect, as it does `react/react` for `facebook/react`, and the full commit pins the content.
- 2026-12-29: the number and size of the files are read from the commit before any file is written.
- 2026-12-29: `doctor` runs under Node.js's permission model with no write allowed, a throwaway home, and only PATH and the temp and system folders as environment. The model does not cover git, the one program an audit starts.
- 2026-12-29: a repository that has the kit's state folder or hook folder is left out. Why: `doctor` would check an install there and run its hooks' self-tests, or refuse a broken one, which looked like a crash.
- 2026-12-30: a run over 3 s (`limits.targetSeconds`) is named in the summary and passes; one over 10 s still fails. Why: v0.2 promises 3 s or less, and the slowest of all 25 took 1.5 s on a Mac, but GitHub's runner is not measured, and a job that is red for no reason is soon ignored.
- 2026-12-30: `--keep <new folder>` leaves the repositories there, to read a finding beside its file. It refuses a folder that exists. They are strangers' projects with memory files, settings and hooks of their own: read them, and never start Claude Code in them.
- 2026-12-29: the run fails on a crash, on a slow run (over 10 s, stopped at 60 s), when more than 5 repositories were not checked (`limits.unchecked`), and when none was. A finding never fails it, nor do a few repositories that could not be fetched; the summary names them.
- 2026-12-29 (review): each row is written when its repository is done, so a job that hits its 60 minutes keeps what it found.
- 2026-12-29: the summary holds names from the list, results, times and counts per check ID. No text of a repository gets in; an ID that does not look like one counts as a crash. `--reports <folder>` writes the findings to files, for reading on one's own machine. Nothing is ever posted to a project.

## Done

- [x] `scripts/corpus.mjs`, `scripts/corpus-fetch.mjs`, `scripts/corpus.json`, `.github/workflows/corpus.yml` and their tests.
- [x] With the guards taken out at once in a copy, 7 of 27 tests failed. After the review: tests for both fetch time limits, the password helper and the redirect setting, each shown to fail without its guard.
- Without a test of their own: `protocol.allow=never` and `GIT_NO_LAZY_FETCH`. They are a second line: the list allows only github.com over https, and a fetch without a filter has nothing to fetch later. The redirect test asks git for the setting; it does not follow a real redirect.
- [x] Run on five on macOS: claude-code-action, pydantic-ai, biome, react and prometheus. No crash, no error, no warning, 8 notes, 0.2 to 1.4 s each.

## What the five showed

- **False alarm, MEM-34 on react**: "no memory file names a command that checks a change". Its settings have a SessionStart hook that loads `.claude/instructions.md`, which names them. A fix for `check-command-heuristic.ts`: stay quiet where the project's settings have a SessionStart hook.
- MEM-13 speaks in all five, also for 90 tokens in react. True, but of no use for a small file.
- MEM-31 names `base-action/CLAUDE.md` and `compiler/CLAUDE.md`. True; the folders are parts with instructions of their own, so there is nothing to do.

## What all 25 showed on 2026-12-30

No crash, no error, 0.2 to 1.5 s each, 9 warnings and 28 notes before the two fixes. Five were read beside their files: material-ui, workers-sdk, aspire, deno and playwright.

- Fixed, MEM-14 on aspire: a path under `extension/` was "gone", though its line names `extension/`. A path is quiet when it exists below a word of its line that has a slash or stands in a code span. A link never is, since its address has to lead somewhere by itself; its advice says where to point it. MEM-17 has the same advice for script paths and does not look at the line.
- Fixed, MEM-34 on material-ui: "no memory file names a command", though AGENTS.md names several and only does not load, which MEM-09 says. An AGENTS.md that only points at CLAUDE.md does not count, since MEM-09 says nothing of it.
- Right and useful: MEM-14 on workers-sdk (a template in another letter case) and MEM-09 on material-ui (CLAUDE.md only links to AGENTS.md).
- Choices and no mistakes:
  - MEM-12 warns at exactly 200 lines (playwright) and at 202 (rails), and each costs 5 points of the score. It stays so (the manager, 2026-12-30): from 201 on, nothing would speak at 200, since INS-13 ends at 199.
  - MEM-12 advises `.claude/rules/` for a long AGENTS.md too, where the other tools that read AGENTS.md would lose the text.
  - MEM-13 and MEM-31 say "nothing is required", so a reader has nothing to do.

## Next step

After #147 is on `main`: point the PR at `main`, make the shared-file edits below in one last commit, merge, and start the workflow once by hand (GitHub offers that only for a workflow on `main`).

## Shared-file edits

For the merge slot's last commit:

- `docs/architecture.md`, rows for the scripts:
  - `scripts/corpus.mjs`: runs the built `doctor` read-only on each repository of `scripts/corpus.json` and prints counts per check; `--only`, `--reports`.
  - `scripts/corpus-fetch.mjs`: `fetchRepository`: one pinned commit, shallow, within time and size limits, running nothing of it.
- `docs/architecture.md`, the CI section: the weekly `corpus.yml`, which is no required check.
- `docs/ROADMAP.md`, for the manager: the second half of the `--badge` item in M2.

## Gotchas / don't try again

- After a rename of the product, `isSetUp` must also look for the folders of the earlier names, as `doctor` will.
- With all inherited git config dropped, a fetch behind a proxy that asks for a password failed ("Proxy CONNECT aborted"), as in Claude Code's sandbox. `http.proxyAuthMethod=basic` fixes it and changes nothing without such a proxy.
- git has no size limit for a fetch, so the script watches the pack grow and stops git. It may overshoot by what arrives in 200 ms.

## Open questions

- For the owner: should MEM-12 advise something else for a long AGENTS.md than `.claude/rules/`?
