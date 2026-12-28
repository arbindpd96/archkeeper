# Feature: v0.1-m7-doctor

Status: in progress | Branch: feat/v0.1-m7-doctor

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
- 2026-12-27 (S2): `check-ignore` takes its paths as arguments, in batches, since `-z` needs `--stdin` and the hardened runner has none: adding it would grow the hook bundles, and `stop-check` is at its 30.0 kB cap. A path in a submodule counts as ignored for a finding, while the walk enters submodules, so that a script that lives in one is not called missing.
- 2026-12-27 (S2): the walk's cap is 50,000 entries, which takes about 0.15 s; on this repo the walk takes about 0.09 s.
- 2026-12-27 (S2 security review): the hardened runner takes git from no PATH folder in a `node_modules` or in the enclosing repository, not only outside the project. Why: `npm run` and `npx` put every ancestor's `node_modules/.bin` on PATH, so a monorepo that commits a `git` there had it run. init, update, uninstall and the hooks share the runner, so the fix covers them too. `findProgram` for npm and ruff leaves out `node_modules` only, since a monorepo's own `.venv` on PATH is where ruff is meant to come from.

## Done

- [x] S0: this memory, and question D's answers in `docs/ROADMAP.md` and `docs/decisions.md`.

- [x] S1: the skill rules and `loadedText` in core (b678fe4); `locatedImports`, the lexer's reasons and token places (eed3c28); the finding, the exit code, `MemoryView`, the report's `doctor` member and the exported helpers (the commit that adds this line). `npm run check` green before each commit. No changeset yet: it comes with the command (S6).

- [x] S1 review fixes (0b1fe33): `FolderAbove.home`, `FolderView.listing`, `ProjectWalk.unread`, an import's `offset`, and no import given another's place.

- [x] S2: `doctorView(rootReal, home)` in `src/cli/doctor-view.ts`, with `doctor-lookup.ts` and `doctor-walk.ts` (the commit that adds this line). Nothing in the CLI imports it before S6, so the tarball does not show its size yet.

## Next step

S3 of #42: `src/core/doctor/load-graph.ts`, `line-map.ts`, `fix-text.ts` and `memory-checks.ts` (MEM-01 to MEM-08 and MEM-19), on `MemoryView`. Build the line mapping on `visitPlaced` and `linesAt` (`src/core/token-places.ts`) rather than searching again. First the maintainer decides on the tarball's 300,000-byte cap (see Open questions).

## Gotchas / don't try again

- The Gotchas of [v0.1-m7-lifecycle](../v0.1-m7-lifecycle/MEMORY.md) hold here too.
- `AGENTS_IMPORT` is a global regex: use it with `replace` or `matchAll`; `test` keeps its `lastIndex` between calls.
- Where marked rewrites a link's text (`\]` to `]`), an import inside it is found by a search within that token's own text, with and without each `\`. An import the search misses has no `offset`; its `raw` is `@` and the path, and its `line` is where that text starts, never the import before it (0 of 300,000 random texts misplaced).
- One rare case stays wrong: the same path written first in a code span and then as an import, both inside such a link's text (``[a\]b\n`@b]c.md`\n@b\]c.md](u)``), gets the code span's line.
- For S6: 8,000 link definitions (166 KB) take marked about 1.9 s to lex, as they did before part B, so one such file breaks the 1 s target for the memory checks.

## Open questions

- For the owner: confirm or change the three defaults above.
- For the maintainer: the tarball will pass its 300,000-byte cap (ADR-0017) when S6 wires `doctor` in. S1 and S2 add about 8.2 kB, gzipped, that no command imports yet; with part A's tip at 291.8 kB (c91d846) that alone reaches about 301 kB, before S3 to S6.
