# Feature: v0.2 test guard (HOOK-1)

Status: done, merged into v0.2 (#168) | Branch: feat/v0.2-test-guard, stacked on build/smaller-cli (#129)

## Goal

Claude cannot call a task done while the project's tests fail: a Stop hook runs them when code changed, only with a command the user agreed to, and sends Claude back a limited number of times.

## Decisions (never undo without asking)

- 2026-12-29: The guard extends the `stop-check` module instead of adding a second one. Why: two hooks that run the same tests would double the wait and could disagree.
- 2026-12-29: Three blocks in a turn, counted for each session; the count starts anew when `stop_hook_active` is false. After the third, or when nothing changed since the last failure, Claude may stop and the user gets a message that the task is not done. Why: one block misses a fix that does not work, and Claude Code itself overrides a hook after 8 blocks in a row. Departs from ADR-0015's Stop rules; the proposed note there waits for the owner.
- 2026-12-29: The user's yes is recorded as a hash in `<state dir>/local/stop-agreed`, by `init` and `update` only. It covers the command and, for npm, every `package.json` script and the project's `.npmrc` (its `script-shell` names the program npm runs scripts with). It is bound to the folder's real path and the inode of the local state folder. Why: a pull, a branch or Claude's own edit may rename the command, and none of them is the user's yes.
- 2026-12-29: A scripted run gives no yes without `--stop-check`; `update` in a terminal asks, with no as the default, and shows the script. The yes covers what was shown, not what the file says once the question is answered.
- 2026-12-29: `--stop-check` agrees only to the command init detects itself. Why: init keeps a command the config already names, and in a cloned repository that is somebody else's choice.
- 2026-12-29: The tests run under a supervisor, the hook's own bundle with `--supervise`. Why: Claude Code discards a hook that times out or is interrupted, and its docs do not say that the children end too.
- 2026-12-29: A failure is repeated once inside the same time limit, only when the first run used less than half of it. A pass on the repeat counts as green, and the user is told that a test may be flaky.
- 2026-12-29: The reason tells Claude to fix the tests before any report another hook asks for. Why: the proof hook of #120 may block the same stop, Claude Code's docs do not say how two reasons combine, and this wording holds in either order. Tried with #120's real hook in a throwaway merge: failing tests and no report, both block and the order is stated; failing tests with a report, only the guard blocks; passing tests and no report, only the proof hook blocks.
- 2026-12-29: Output lines with a likely secret, private keys and the values of environment variables named like a secret are left out before the cut to 39 lines of 200 characters.
- 2026-12-29 (review of fb01d04): The yes also covers the `.npmrc` of each folder above the project, up to the home folder. Why: in a workspace package npm takes the workspace root's, whose `script-shell` then ran with no new yes. `--no-workspaces` on the guard's npm is not enough: an `npm run` inside the agreed script still ran it (tried with a marker).
- 2026-12-29 (review): Scripts of workspace packages stay outside the yes, and the docs say so. Why: a commit that changes one could change a test file just as well, and the hook has no bytes left for them.
- 2026-12-29 (review): When Claude was sent back over a failure and then commits or undoes that work, the user is told once that no new run followed. Nothing runs, since committed work is not checked.
- 2026-12-29 (review): Colour codes and links are removed before the output is scanned, since one in the middle of a secret hid it. `_PAT`, `_PASS`, `_PWD` and `_AUTH` join the secret names, with the underscore, since `PWD` is the working folder.
- 2026-12-29 (review): `init` shows npm's script under the plan, not in its first question. Why: the recorded yes is the one to the plan, and the script shown there is read with the hash.

## Numbers (2026-12-29, macOS, Node.js 26.5.1)

- Hook bundle: 39,962 of 40,000 bytes (29,996 before the feature, 39,312 before the review's fixes).
- Tarball: 246.5 kB of 350 kB, about 8.0 kB more than the base; the plan expected 2.5 kB. The hook is about 3.2 kB of it when gzipped alone, and init's and update's side 1.9 kB.
- Always-on tokens: +0 in every preset; a block costs Claude the header and at most 39 lines, under 9,000 characters.
- Latency without a test run: p50 62.5 ms, p95 65.3 ms (budget 200 ms). With one: the tests' own time, twice when they fail fast.

## Done

- [x] Hook, agreement, supervisor, output filter and count of tries, with tests
- [x] Each protection removed in a throwaway clone, and its tests seen failing: agreement, its binding to the folder, the cap, the repeat, the secret filter, the process-group kill
- [x] User docs, changeset, tape (written, not recorded), proposed ADR-0015 note

## Next step

A recheck of the review's fixes and green CI, then the owner's answers below. The maintainer records `test-guard.gif` with `node scripts/render-tapes.mjs --live test-guard`.

## Gotchas / don't try again

- The bundle has 38 bytes of room, so any addition to it, or to the core code it shares, needs bytes freed first or the owner's new cap. Loading the logic behind a dynamic import, as the other hooks do, costs 2.8 kB.
- `supervise.ts` must import only `node:` built-ins, since vitest starts the TypeScript file itself.
- `test/secrets.test.ts` ties the layout of `src/core/secrets.ts` to this repo's own guard, so the list cannot be stored more compactly.
- The test for a process in a group of its own needs `/bin/ps`, which the agents' sandbox refuses, so on macOS it runs only in CI.

## Known limits

- Tests, tool configs, scripts of workspace packages, `node_modules` and `.venv` are code the agreed command runs; a change to them needs no new yes. Neither does one to the hook's environment, such as `NODE_OPTIONS`, or to the hook and its registration.
- Without `/bin/ps` only the run's own process group is killed.
- Something that can already write inside the project's local state folder and knows the scheme could forge the record. It could equally change a test file, which the agreed command runs.
- On Windows a process left behind after a normal end is not found. On macOS and Linux one that moved to a process group of its own and outlives a normal end is not found.
- A secret in an unknown shape, such as a password from the project's own settings file, can reach Claude when a test prints it.
- Users of 0.1.0's stop check must agree once, through `update` in a terminal; until then the check runs nothing and says so once.

## Open questions (for the owner)

- Which presets? Recommended, as in the plan: full only, and off until the user agrees. `modules/presets.json` already has it there, so nothing changed.
- The ADR-0015 note: three blocks and running while `stop_hook_active` is set, the agreement record, the supervisor, and no dynamic import. Accepted by the owner on 2026-12-30.
- Any script edit, also an unrelated one such as a new `lint` script, turns the guard off until the user agrees again, and it says so only once. Answered 2026-12-30: `doctor` says when the stop check is off because the agreed scripts changed; session start does not repeat it (the owner). Built as INS-17.

## Shared-file edits (for the merge slot's last commit)

- `docs/architecture.md`
  - `src/hooks/stop-check.ts`: "The stop-check entry (#38): `launch` with its logic loaded at once, to fit its budget; with `--supervise` the bundle is the supervisor of a test run".
  - `src/hooks/runtime/stop/stop-check.ts`: "The test guard's hook module: before Claude stops, runs the agreed command `checks.stop` names when work files differ from HEAD and their change set is not settled; repeats a failure once, blocks at most three times in a turn, then tells the user".
  - `src/hooks/runtime/stop/runner.ts`, `fingerprint.ts`: add "`runSupervised` starts the supervisor; `sha256`".
  - New row, `src/hooks/runtime/stop/supervise.ts`: "The supervisor of a test run: time limit, output kept to its last 200,000 characters, and the kill of the process tree; imports only `node:` built-ins".
  - New row, `src/hooks/runtime/stop/agreement.ts`: "What a yes to the test command covers (`commandMeaning`), whether it was given here (`isAgreed`) and its record (`recordAgreement`), which only init and update write".
  - New row, `src/hooks/runtime/stop/memory.ts`, `output.ts`: "The guard's state between stops, with each session's count of blocks; the quoted last lines of a run without likely secrets".
  - New row, `src/cli/stop-agreement.ts`: "init's and update's side of the yes: the warning, the question, the record and the Next step while the check stays off".
  - `.archkeeper/local/` row: add `stop-agreed`.
- `docs/decisions.md`: "The stop check runs only a command the user agreed to in this folder, as the project's files then define it, blocks at most three times in a turn, repeats a failure once and leaves no test process behind | ADR-0015 | v0.2-test-guard | 2026-12-29".
- `README.md`, Tests before done: replace "a failure goes back to Claude once for each set of changes" with "a failure goes back to Claude, up to three times in one turn", and add "It runs only the command you agreed to; when that command or your npm scripts change, it waits for your new yes." Show `test-guard.gif` once it is recorded.
- `docs/ROADMAP.md` (manager): v0.2 M4, "full test guard Stop hook" can be ticked once this merges.
