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

## Next step

S5 of #42, the install checks, as `m7b-plan.md` says; then S6 wires `memoryFindings(view, lock)` into the command. Watch the tarball: 252.6 kB now, about 280.4 kB with S1 to S4 wired in (the gzip difference of `dist/main.mjs`, 27.8 kB), so S5 to S7 have about 19 kB of the 300 kB cap. They were estimated at 12 to 17 kB, which gives 292 to 297 kB for the finished doctor.

For S5 and S6, from the S2 and S3 reviews:

- S6 (finding 12 of the S3 check): a finding's `file` is the raw path, since the ignore answer and `local` need it. Put it through `shown`, which escapes it and hides a likely secret, when printing and in `--json`.
- "Could not check" is reported as such, never as clean: an `unanswered` path, a folder in the walk's `unread`, a `refused` or `outside` listing, a file over 4 MiB.
- `ignored` starts git at each call (20 calls took 249 ms, one call with 20 paths 12 ms), so gather the paths and ask once.
- `read` serves any file of the project. A rule must not read a `.env`-style or secret-like name (`src/core/targets.ts`, `src/core/imports.ts`), and no finding may quote a file's contents.
- S5 looks for `claude` with `findProgram`, which leaves out every `node_modules` but not the enclosing repository: pass `repositoryRoot(root) ?? root` as its project.
- S5, from part A's last fixes: `safetyGaps` has four causes, `removed`, `missing`, `disabled` and `changed`, and doctor words each; `readSnapshot` always holds `.claude/settings.local.json`, which the kit never owns, so it is no drift and its text is never quoted; hook bundles that a registration keeps have their reasons in `HELD_REASONS` (`src/core/ownable.ts`); a retired file or entry is not drift.

## Gotchas / don't try again

- The Gotchas of [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md) hold here too.
- `AGENTS_IMPORT` is a global regex: use it with `replace` or `matchAll`; `test` keeps its `lastIndex` between calls.
- Where marked rewrites a link's text (`\]` to `]`), an import inside it is found by a search within that token's own text, with and without each `\`. An import the search misses has no `offset`; its `raw` is `@` and the path, and its `line` is where that text starts, never the import before it (0 of 300,000 random texts misplaced).
- For S6: 8,000 link definitions (166 KB) take marked about 1.9 s to lex, as they did before part B, so one such file breaks the 1 s target for the memory checks.
- Limits of the view: git still reads the files a repository's config includes (`include.path`), as config only; git before 2.32 follows a linked `.gitignore`; the root of the macOS data volume, `/System/Volumes/Data`, is not known as a folder above home when the project itself is there.
- Limits of where git may come from:
  - Only the nearest repository is left out, so a PATH folder of an outer one still counts: the repository around a linked worktree, a nested clone or a submodule, or around a project that holds a stray `.git`. A `node_modules` is left out everywhere.
  - A repository is known by its real path as text, so a PATH folder of it spelled `/System/Volumes/Data/...` still counts, unless it is in a `node_modules`. Comparing inodes does not fit: `stop-check` is at 29,996 of its 30,000 bytes and `format-on-edit` at 29,999.
  - `findProgram` for npm and ruff leaves out every `node_modules` by its written path, but not the rest of the repository.
  - Where the home folder is itself a repository, a git installed inside it, such as in `~/.local/bin`, is no longer found for a project that has no repository of its own.
- Limits of the memory checks:
  - They do not match the patterns of `claudeMdExcludes` (MEM-25 is v0.2), so a finding may be about a file Claude Code leaves out; none is an error then, and MEM-19 says so. The user's own settings are never read.
  - MEM-14 needs the first folder of a path to exist, so a path whose whole top folder is gone goes unreported.
  - MEM-16 and MEM-17 do not follow a `cd`, and leave out `yarn`, `bun` and the short forms, which also run binaries.
  - One file's Markdown is bounded, but not their number: a project of thousands of rules made to be slow to read makes doctor slow.
  - `[text](@path)` counts as an import after a character, so MEM-03 warns of it when that file exists and nothing loads it.

## Open questions

- For the owner: confirm or change the three defaults above.
