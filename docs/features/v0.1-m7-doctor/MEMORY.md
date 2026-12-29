# Feature: v0.1-m7-doctor

Status: in progress | Branch: feat/v0.1-m7-doctor-3

## Goal

v0.1 milestone M7 part B: `doctor` v0 with install and memory-file checks (#42), the packed-tarball two-version e2e (#43) and the live acceptance checklist (#44). Done means every acceptance criterion of the three issues holds (an ADR or a recorded decision wins where an issue differs), `doctor` writes nothing and makes no network call, and `npm run check` is green. Part A (`update`, `uninstall`) is [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md).

## Decisions (never undo without asking)

- 2026-12-27 (the owner, ROADMAP question D): warnings make `doctor` exit 1 only under `--strict`; errors always do. Why: a warning depends on intent or on the machine, so CI fails on one only when asked to.
- 2026-12-27 (the owner, question D): `doctor` may read folders above the project up to the git root, never in the home folder or above it. Why: memory files there change what Claude Code loads in the project, and the home folder is private.
- 2026-12-27 (the owner, question D): MEM-21 to MEM-23 (private-file import, rule frontmatter, rule file names) stay in v0.2.
- 2026-12-27 (the owner, question D): v0.1 has no way to silence a finding. Adding an ignore list after 0.1.0 will need a config migration (ADR-0014).
- 2026-12-27 (the coordinator's defaults, which the owner was told of and may still change):
  - `doctor` refuses in a project with neither config nor lock and names `init`; v0.2's audit mode lifts this.
  - It runs `claude --version` with a timeout.
  - The JSON reports carry no format version in v0.1.
- 2026-12-27 (S1): a finding's `file` and `line` may be null, for a check about the machine (Node.js, `claude --version`) or about no one line. The report's `kit` is `{ lock, running }`, not update's `{ from, to }`, since doctor moves nothing; `grammar` is `IMPORT_GRAMMAR_VERSION`.
- 2026-12-27 (S1, #42's implementation notes): `locatedImports` gives `read`, `skipped` (`size`, `nul`) or `unanalysed` (`work`, `depth`, `marked`, `nul` in an absolute path, `nested-paths`), each cause with its line. It reads the body under a frontmatter `paths`, where `memoryImportList` still says it cannot tell, so init, update and uninstall read exactly as before (400,000 random texts gave the same lists).
- 2026-12-27 (S1): a top-level token's place is noted as marked reads it, not found by searching for its raw text as #42 proposes, so a link reference definition that repeats an import never takes its line. Nested tokens are looked up inside their parent, without white space.
- 2026-12-27 (S1, refines M3's "the static rules live in `test/static-rules.ts`"): the skill rules move to `src/core/skill-rules.ts`, so doctor and the static test share one list (ADR-0015); the settings, CLAUDE.md and agent rules stay in the test.
- 2026-12-27 (S1): `loadedText` keeps the context budget's results but no longer rescans for each unclosed comment, since doctor reads files a hostile repository wrote.
- 2026-12-27 (S2): in a view of the home folder, of a folder above it or of `~/.claude`, nothing at all is read, also when the project itself is one of these; `listing` and `real` still show what is there. Elsewhere a file whose real path is in `~/.claude` is not read, for a dotfiles repository that holds it.
- 2026-12-27 (S2): `check-ignore` takes its paths as arguments, in batches, since `-z` needs `--stdin` and the hardened runner has none: adding it would grow the hook bundles, and `stop-check` is at its 30.0 kB cap. The walk enters submodules, so that a script that lives in one is not called missing.
- 2026-12-27 (S2): the walk's cap is 50,000 entries, which takes about 0.15 s; on this repo the walk takes about 0.09 s.
- 2026-12-27 (S2 security review): the hardened runner takes git from no PATH folder in a `node_modules` or in the enclosing repository, not only outside the project. Why: `npm run` and `npx` put every ancestor's `node_modules/.bin` on PATH, so a monorepo that commits a `git` there had it run. init, update, uninstall and the hooks share the runner, so the fix covers them too. `findProgram` for npm and ruff leaves out `node_modules` only, since a monorepo's own `.venv` on PATH is where ruff is meant to come from.
- 2026-12-27 (S2 reviews): `ignored` gives three sets, `ignored`, `inSubmodule` and `unanswered`, and no longer all or nothing. Why: a submodule's file is shared, so its finding is not `(local)`, and one path git refuses must not cost the others their answers. A view asks git through one asker with 5 seconds in all.
- 2026-12-27 (S2 security review): git is not asked where `core.worktree` names another folder or `.git/info/exclude` is a link, found with one `git rev-parse`, so that no home file becomes ignore rules. This is the one git command beside `config` and `check-ignore`.
- 2026-12-27 (S2 security review): a path with a NUL or of over 4,096 characters is missing, before any lookup, and unanswered.
- 2026-12-27 (S2 security review): the home folder, `~/.claude` and the folders above them are known by device and inode as well as by real path, since macOS gives each folder of the data volume a second real path under `/System/Volumes/Data`.
- 2026-12-27 (S2 security review): after opening a file the view checks that its path still leads to that same file with no link on the way, so a folder swapped for a link meanwhile gives no text.
- 2026-12-28 (the coordinator, ADR-0017 note): the CLI bundle drops JSDoc, as the hook bundles do. Why: `doctor` would have taken the tarball past its 300 kB cap, and most of that text was inlined libraries' JSDoc. The code stays unminified and no budget changes.
- 2026-12-28 (the coordinator): part B now sits on `main` at 258164a, part A merged, on `feat/v0.1-m7-doctor-2`; its commits were cherry-picked in order from `feat/v0.1-m7-doctor` (9f8d670), which stays as it was.
- 2026-12-28 (the coordinator): the ci.yml gate fix and #76 go in with the M9 release PR, so S8 must not repeat them. S8's own `e2e` job stays in S8.
- 2026-12-28 (S3, where #42 leaves room or the plan differs):
  - `memoryFindings(view)` takes no `context` yet. S4 adds one for the lock, when a kit block's fix needs it.
  - MEM-11's error for a file over 4 MiB is in S3, not S4, so that such a file never passes for clean. S4 adds only the note above 95% of the limit.
  - MEM-05 reports the import that is the fifth hop, not each deeper one, whose file Claude Code never reads.
  - An error or warning that a file never loads becomes information whenever a file that may hold more imports could not be read, not only one on the chain, since any of them could load it.
  - MEM-01 is information where git could not say whether the missing path is ignored, or package.json cannot be read.
  - Imports are read only in files at most three hops down, since those of a fourth never load.
  - A name that may hold secrets or personal settings is MEM-19, without its text, wherever it is a memory file or an import; no fix offers one.
  - `local` is true for each file git ignores and, as #42 says, for every CLAUDE.local.md, also a committed one.
  - A path in a fix is escaped, not put through `quoted`, whose JSON quoting would double the backslash of an escaped space.
- 2026-12-28 (the S3 check's 15 findings; 12 waits for S6):
  - A name that holds keys or passwords (`secrets.json`, `id_rsa`, `*.pem`, `.npmrc`, a `secrets/` folder) is never opened. The list is in `isPrivatePath`, for doctor only, so init still maps a project that has one.
  - Where project settings set `claudeMdExcludes`, or cannot be read, no memory-file finding is an error, and one MEM-19 at the setting says why. The patterns are still not matched (MEM-25).
  - A file that only a nested CLAUDE.md or AGENTS.md, a rule above the project or a repository file outside it could load gets information, never "nothing loads it".
  - A memory file that is a link to nothing is MEM-01, a warning. One whose name differs only in letter case is MEM-06, and its imports count as uncertain.
  - Each memory file is opened once and lexed once per check run.
- 2026-12-28 (S4, where #42 leaves room or the plan differs):
  - `memoryFindings(view, lock?)`: the lock chooses the fix for kit text only. Text left alone says `update`. An edited block or file says to correct it, or to delete it and run `update --restore <path>`. Without a lock the fix covers both. A create-only doc never gets `--restore`, and findings about a whole file keep their own fix.
  - MEM-09 is information for a copy of 80% or more, for an AGENTS.md that could not be read, and where another file may load it. It is on the first shared memory file, on CLAUDE.local.md when there is no other, and on AGENTS.md when only a file above the project turns it off. An AGENTS.md that only CLAUDE.local.md imports is a warning when a shared memory file is there.
  - MEM-13 uses doctor's load graph, as the brief says, and so drifts from the context budget (`scripts/context-rules.mjs`): doctor also counts CLAUDE.local.md, an AGENTS.md read by itself, files reached through links or imported from above the project, and a rule whose `paths:` is an anchorless alias; the budget also counts skill descriptions and the session-start output. It says "at least" where a file could not be read.
  - MEM-14, MEM-15 and MEM-17 say nothing of a path that git ignores or that is build output, where MEM-01 gives information, since a memory file often names such a path on purpose. A path in the kit's state folder is never reported. Where git gives no answer they are information.
  - MEM-14 and MEM-17 are a warning for a path that is there only in another letter case, and MEM-19 for one behind a link that leaves the project.
  - A command counts in a code span, a shell code block, or a line of plain text that is nothing but the command and its flags. After a `cd` the rest of the span or block is not checked.
  - A package.json that cannot be read or is over 4 MiB makes a script check MEM-19, never "no package.json". Any unread one in the project makes MEM-16 information.
  - MEM-18 is an error in a memory file, a rule and what surely loads, and a warning in what only an unverified import reaches.
- 2026-12-28 (S5, the install checks, INS-01 to INS-14, where #42 leaves room or the plan differs):
  - INS-01 `node`: see the S5 fixes below, which changed it. INS-02 `claude`: an error below 2.1.277, a warning below 2.1.283, information when there is none. It is asked in its own folder with updates and telemetry off.
  - INS-03: a lock or config that is missing, broken, newer or conflicted, or a lock that lists a file with a secret name, which is then never opened. Only the missing lock is a warning. The kit's files cannot be compared then, hooks included, and the finding says so.
  - Planning runs with the project as its home folder and no git, so doctor never reads `~/.claude/settings.json` for update's warnings, and a drift is compared straight with the lock and the running render, not through `plannedWrites`.
  - INS-04 is one information line for all that `update` would change. INS-05: gone is a warning, edited is information. Retired files and entries, create-only docs, personal settings and what another check reports are no drift.
  - INS-06 a sidecar that waits (warning), INS-07 base copies missing (warning) or corrupt (error).
  - INS-08: a registered kit hook is started only when it is exactly the running render. Changed, gone or failing is an error, also when the lock's hash was moved along; one another version wrote, or that the kit retired, is a warning. After an upgrade each hook that changed warns until `update` runs.
  - INS-09 does the same for a kit skill, as a warning. INS-10 words each safety gap as `update` does (warning), or says that the config leaves safety out (information).
  - INS-11 settings that a project file cannot or should not set (warnings), INS-12 an MCP server without a `type` (an error with a `url`), INS-13 a CLAUDE.md of 101 to 199 lines, INS-14 state files that git tracks (warnings).
  - Settings are read through a link inside the project, as Claude Code does; those that lead outside are reported as not checked, never as lacking a guard. No finding shows a value.
- 2026-12-28 (the S4 check's 10 findings and its nit):
  - The words of #42 still exempt their whole line. Common ones (not, no, deleted, moved, e.g., optional) exempt only the sentence around the path or command, up to 300 characters each way, so that a "not" elsewhere in a long paragraph hides nothing. A word that is part of a path exempts nothing.
  - A path that is there from a folder above the project is not reported, and a script is information where a folder above has a package.json, which doctor may not read.
  - A path without an extension or an end slash is information, since it may be a branch or a route. `a.js` counts as there when `a.ts` is.
  - Only blocks in a shell language or in none hold commands. #42 lists the exceptions instead (json, yaml, js).
  - A link's fix is written from the folder of its file.
- 2026-12-28 (S8 and the documents of S7, where #43 leaves room):
  - The kits are installed once each beside the example copies, not into them: an offline `npm install` in ts-app would need its devDependencies.
  - kit-next is described by `overlay.json` (text to append, files to add and retire), not by whole copies of kit files, which would go stale. It retires a hook in every preset and a skill in medium and full.
  - The stub also logs each program started, and only local git commands pass, since a `git fetch` would not show in a Node.js stub.
  - The job summary reports the tarball size and the warm init time; `npm run context` in Package checks still gates the time.
  - `npm run e2e` is not part of `npm run check`.
  - doctor's findings are compared by ID and file, not by severity or wording, which may still change. A stand-in `claude` comes first on PATH, so the real one never starts, and doctor's own self-tests run under the network stub too.
- 2026-12-28 (S6, the command, where #42 leaves room):
  - A finding prints as #42 says, with its check's ID and `(local)` after the problem, under Errors, Warnings or Notes; `--json` has the same order. The report also names the Claude Code version whose import grammar doctor models.
  - A finding's `file` goes through `shown` in one place, `reportedFindings`, for the terminal and `--json` alike, so a tool that reads the JSON gets an escaped or hidden name for a hostile file, not one it can open.
  - "Neither config nor lock" means that nothing is at either path. State behind a link that leaves the project is INS-03, not a refusal.
  - `programsFor` is part of `CliContext`. The tests' `runDoctor` throws where a test gives no programs, and the one test of the real bin has an empty folder as PATH, so none starts `claude`.
  - After init on a project that had its own `why` skill, the sidecar init left is a warning (INS-06): init exits 2 for the same reason.
- 2026-12-28 (S5's security check): INS-10 also reports a guard registration that only the lock vouches for (`vouched`), whatever version the lock names. Why: the lock is committed, so a matcher that never fires, with its hash moved along, passed as the kit's. After an upgrade that changes a registration it warns until `update` runs, as INS-08 does. update itself gives no such warning, since it writes that registration anew.
- 2026-12-28 (the S5 check's fixes, where they change a decision above or leave the report's advice):
  - Every program doctor starts gets only the PATH folders git gets (`trustedPath`), 5 seconds each and 10 in all, and none starts in the project. A `node` that is a version manager's script or link is not started (information): in the project a file there could name the program it runs, and in any other folder it answers for another Node.js.
  - INS-01 is an error where PATH holds no `node`, and a warning where the only one is in the repository, a `node_modules` or a relative folder.
  - A path is exempt from "is missing" only by the words of #42 and by words that say it is gone. `not`, `no`, `cannot` and `n't` make the finding information. `before`, `until`, `without`, `unless`, `forget` and `skip` end the exemption, but beside a word of #42 ("Create X before Y") the finding is information, not a warning.
  - INS-05's fix names only the kit's block or entry to delete in a shared file, and the whole file only where it is the kit's alone. The render says which, never the lock.
  - INS-04 is a warning when the lock names the running version and `update` would still rewrite text the lock lists: someone may have changed both. It names three paths.
  - Settings that cannot be read count as running each kit hook that is there. `disableAllHooks` in the personal settings is a local warning (INS-08).
  - A path no one may read is INS-03 at that path. `stateAt` no longer turns a refused path into "other": planning reads each such path first, so nothing reached that guard.
  - A report lists at most 100 findings of one check and severity, then one line with the number of the rest.
  - Many findings have shorter words, to keep the tarball under 295 kB.

- 2026-12-29 (the S9 reviews' fixes, where they change a decision above or leave the reviews' advice):
  - INS-04 replaces the S5 decision. It is a warning only where the lock vouches for text that this kit writes otherwise and that no project file explains: a kit block, skill, hook or registration, whatever version the lock names. Why: a new package script changed the command table of AGENTS.md, so `--strict` failed on an everyday change; and an older version in the lock must not soften a changed text. In the command table and the list of docs, lines of the kit's own shape count as the project's, so a changed row there stays information. All of it has the hint that someone may have changed text and lock. It costs about 0.6 kB, under the 1 kB the manager allowed.
  - So after an upgrade of the kit, INS-04 warns until `update` runs, as INS-08 and INS-10 already do.
  - A guard comes back in the order script, then registration, since the kit registers only its own script. While a hook's file is gone, INS-04 says to put it back first, as `update` would remove its registration. The advice depends on whether the lock still lists the entry (`unlisted` where it does not), and a test runs it word for word for each guard and each way to lose it.
  - INS-11 warns when the shared settings cannot be read. A settings or MCP file over 1 MiB is an INS-03 error and nothing is compared: planning parses it about ten times, and 3.9 MB of spaces took 4.7 s here.
  - git's 5 seconds count only its own time. Before, a slow `claude` used them up and a broken import became a note.
  - No program comes from any repository around the project, git's included, but for one that holds the home folder, which is the user's own: else a dotfiles repository would hide `~/.local/bin`. The hooks still leave out only the nearest repository, since their bundles must not change here.
  - What `optOut` leaves out of the safety module is INS-10 information.
  - A sentence that asks for a path ("Run X; it will check the types") gets a note where the words of #42 made it silent. `like`, `such as`, `copy`, `name` and `rename` make a finding a note.

## Done

- [x] S0: this memory, and question D's answers in `docs/ROADMAP.md` and `docs/decisions.md`.

- [x] S1: the skill rules and `loadedText` in core (a2144ab); `locatedImports`, the lexer's reasons and token places (0dc1266); the finding, the exit code, `MemoryView`, the report's `doctor` member and the exported helpers (the commit that adds this line). `npm run check` green before each commit. No changeset yet: it comes with the command (S6).

- [x] S1 review fixes (895bcd5): `FolderAbove.home`, `FolderView.listing`, `ProjectWalk.unread`, an import's `offset`, and no import given another's place.

- [x] S2: `doctorView(rootReal, home)` in `src/cli/doctor-view.ts`, with `doctor-lookup.ts` and `doctor-walk.ts` (362e6ec). Nothing in the CLI imports it before S6, so the tarball does not show its size yet (S1 and S2 add about 7.5 kB, gzipped, without JSDoc).

- [x] S2 review fixes: git from no `node_modules` or enclosing repository (a2b355b), ignore answers path by path, and the home folder by inode with files checked once open.

- [x] Moved onto merged part A; uninstall and update name a file whose search was incomplete beside the ones they found (the commit before the one that adds this line).

- [x] S2 re-check fixes: composed names on macOS (46ab067), no answer past a link that leads nowhere and an ignored clone called ignored, with a test that every path is in a set or truly not ignored, and no git from a PATH link to a `node_modules` (b0f2d7c).

- [x] S3: `memoryFindings(view)` in `src/core/doctor/memory-checks.ts` with MEM-01 to MEM-08, MEM-11's size limit and MEM-19, and `test/doctor-projects.ts`. No error or warning on the fixtures after init in each preset, nor on this repository. It takes 34 ms here cold, and 0.4 s on 100,000 files with one broken import. It adds about 11.2 kB gzipped once S6 wires it, on top of the 7.6 kB of S1 and S2.

- [x] S3 fixes: findings 1 to 11 and 13 to 15 of the S3 check, one commit per finding or group (98d8693 to 60a5ddd), with tests of files made to break doctor (link loops, 400 kB paths, 3,000 chained imports, lone surrogates). 17 rules or guards were disabled one at a time, and a test fails for each; 7 of them had none before.

- [x] S4: MEM-09 to MEM-18 and the fix for kit text (rule 5), in d543876. No finding but MEM-13 on a fresh init of the example projects in each preset, nor on this repository, which takes about 0.1 s cold.

- [x] S5: `doctorInstall(session, place)` in `src/cli/doctor-install.ts` with INS-01 to INS-14, `programsFor` in `src/cli/doctor-programs.ts` (ce5935d, 3e7ffcd). No error on a fresh init in each preset. It takes about 0.25 to 0.5 s with the real self-tests. 18 guards were disabled, and a test fails for each. `main` at 191edad is merged in (1e7fe53).

- [x] S4 fixes: findings 1 to 10 of the S4 check and its nit (e1a3ce3). 27 of the new tests fail on the code before. The slow cases take under 0.4 s, from 5 to 20 s, and the 10 false warnings on real packages of a larger repository are gone.

- [x] S8 (#43): `npm run e2e` with its CI job, and a gate test that fails when a push skips any other job. doctor runs after init, after the edits and after the update, and must find exactly the listed IDs. Eight ways to break the kit and five to break doctor were tried, and the e2e fails for each. It has not run on Linux or Windows yet.

- [x] S7 (#44): `docs/testing/live-acceptance.md` and the release pull request template. The live run is still to do.

- [x] S6: the `doctor` command, `src/cli/doctor.ts` and `src/cli/doctor-report.ts`, with `--json` and `--strict`, `internal: true` until its demo is there. No error or warning on a fresh init of the three example projects in each preset. 10 guards and connections were switched off, and a test fails for each. Times without `claude --version`: 0.3 s for a small install, 0.5 s on 100,000 files; the memory checks take 0.1 s on this repository.

- [x] S5 fixes: the 14 findings of the S5 check and its nits, on `fix/v0.1-m7-doctor-s5` (7bb9311 to d3cde15). 5 of the 6 guards that no test caught have one now, and the sixth is gone.

- [x] S7, the tape: `docs/media/tapes/doctor.tape` shows a missing import found and fixed. `test/doctor-tape.test.ts` plays it, and shares `test/tape-player.ts` with the lifecycle tape's test. A tape broken in four ways fails all four tests.

- [x] S9 fixes: both final reviews' findings, on PR #127. Left: `docs/ROADMAP.md` still says that doctor "warns" without a `node`, where it gives an error, since another branch owns that file.

## Next step

Merge PR #127, which holds S1 to S9, once CI is green; the recheck of the S9 fixes passed. The README text for doctor is a follow-up PR of its own, once PR #130 (the README rewrite) is on `main`. The maintainer pulls and commits `doctor.gif` from a `demo-gifs` run, and `doctor` changes from `internal: true` to a `demo` with it. Watch the tarball: it is 297.0 kB, the README section adds an estimated 0.5 to 1 kB, and CI measures about 1.4 kB more than this machine, so it must stay at 297 kB or less here.

For later changes to the checks, from the reviews:

- "Could not check" is reported as such, never as clean: an `unanswered` path, a folder in the walk's `unread`, a `refused` or `outside` listing, a file over 4 MiB.
- `ignored` starts git at each call (20 calls took 249 ms, one call with 20 paths 12 ms), so gather the paths and ask once.
- `read` serves any file of the project. A rule must not read a `.env`-style or secret-like name (`src/core/targets.ts`, `src/core/imports.ts`), and no finding may quote a file's contents.
- For S8, which the S4 check could not cover: a run on Windows, and hostile files on a real disk with git (odd encodings, thousands of rules).
- From the S9 recheck, minor: where a guard's script was changed without the lock and its registration is gone too, the first command INS-10 names exits 1. Its error says to delete the file first, which works, and the warning stays until then. `gapWords` (`src/cli/update-warnings.ts`) could say to delete a changed script first.
- From the S9 recheck, minor: with the lock's hash moved along, any sentence after "No build, test or lint commands" in AGENTS.md is only a note, as a changed table row is. Matching that one line exactly in `FROM_PROJECT` (`src/core/doctor/update-check.ts`) would close it.

## Gotchas / don't try again

- The Gotchas of [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md) hold here too.
- `AGENTS_IMPORT` is a global regex: use it with `replace` or `matchAll`; `test` keeps its `lastIndex` between calls.
- Where marked rewrites a link's text (`\]` to `]`), an import inside it is found by a search within that token's own text, with and without each `\`. An import the search misses has no `offset`; its `raw` is `@` and the path, and its `line` is where that text starts, never the import before it (0 of 300,000 random texts misplaced).
- For S6: 8,000 link definitions (166 KB) take marked about 1.9 s to lex, as they did before part B, so one such file breaks the 1 s target for the memory checks.
- Limits of the view: git still reads the files a repository's config includes (`include.path`), as config only; git before 2.32 follows a linked `.gitignore`; the root of the macOS data volume, `/System/Volumes/Data`, is not known as a folder above home when the project itself is there.
- Limits of where git may come from:
  - For the hooks only the nearest repository is left out, so a PATH folder of an outer one still counts (doctor leaves out all of them since S9): the repository around a linked worktree, a nested clone or a submodule, or around a project that holds a stray `.git`. A `node_modules` is left out everywhere.
  - A repository is known by its real path as text, so a PATH folder of it spelled `/System/Volumes/Data/...` still counts, unless it is in a `node_modules`. Comparing inodes does not fit: `stop-check` is at 29,996 of its 30,000 bytes and `format-on-edit` at 29,999.
  - `findProgram` for npm and ruff leaves out every `node_modules` by its written path, but not the rest of the repository.
  - Where the home folder is itself a repository, a git installed inside it, such as in `~/.local/bin`, is no longer found for a project that has no repository of its own.
- Limits of the memory checks:
  - They do not match the patterns of `claudeMdExcludes` (MEM-25 is v0.2), so a finding may be about a file Claude Code leaves out; none is an error then, and MEM-19 says so. The user's own settings are never read.
  - The words that exempt a line or a sentence are English only, so a memory file in another language that names what must not be there gets a warning. In a code block and a line of plain text only the words of #42 on that line count.
  - A binary counts as built only after `-o` in the same file, not after `make` or `cargo build`.
  - MEM-14 needs the first folder of a path to exist, so a path whose whole top folder is gone goes unreported.
  - MEM-16 and MEM-17 do not follow a `cd`, and leave out `yarn`, `bun` and the short forms, which also run binaries.
  - One file's Markdown is bounded, but not their number: a project of thousands of rules made to be slow to read makes doctor slow.
  - `[text](@path)` counts as an import after a character, so MEM-03 warns of it when that file exists and nothing loads it.

## Open questions

- **Answered 2026-12-29 (the owner).** The three defaults above: the JSON reports get `reportVersion`; the other two stay. A missing `node` stays an error, and INS-04 stays as decided on 2026-12-29.
