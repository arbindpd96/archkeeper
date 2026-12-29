# Feature: v0.2-duplicates

Status: in progress | Branch: feat/v0.2-duplicates (stacked on build/smaller-cli)

## Goal

A PostToolUse hook that tells Claude when a function it just wrote already exists in the project (package HOOK-2, v0.2 M4). Done when it finds at least 80% of seeded duplicates with at most 1 false positive per 100 edits, never blocks, stays under 200 ms p95 and 40,000 bytes, and the PR is reviewed.

## Decisions (never undo without asking)

- 2026-12-29: No parser library. A small tokenizer finds module-level functions in TypeScript, JavaScript and Python. Why: a parser does not fit in 40,000 bytes.
- 2026-12-29: Only module-level functions count, never methods or nested functions. Why: classes share method names on purpose, which would be false positives.
- 2026-12-29: The file list comes from `git ls-files` with the ignore rules, through the runtime's hardened runner; without git the hook does nothing. Why: ignored files may be private or generated.
- 2026-12-29: The cache only picks candidates. Each match is checked against the source on disk before it is reported. Why: a stale, damaged or planted cache can then never put wrong text in front of Claude.
- 2026-12-29: Test files and the edited file itself are never matched. Why: near-copies there are usual and wanted.
- 2026-12-29: No record of what was told. Why: an edit reports only functions it adds, so a repeat is rare, and the record cost bytes the cap does not have.
- 2026-12-29: At most 500 module-level declarations of a file, 100 tokens for one declaration's names and 20 written functions are read. Why: without them one crafted file under 200 kB held up every edit for 7 s.
- 2026-12-29 (review): A string ends on its line, and a file left out for its size or long lines is not checked at all. Why: an unclosed string of escaped quotes, in the file or in the edit's own text, took over 10 s on every edit.
- 2026-12-29 (review): The functions of a Write count as new only when `tool_response.type` is `create`, as the hook reference shows, or when the index knew the file. Why: a rewritten file was reported for functions it already had. The reference names no other value, so without that field a new file gets no hint.
- 2026-12-29 (review): The edited file always gets a place among the 3,000. Why: in a larger project some files were never checked.
- 2026-12-29: The 80% target is missed and stays as it is; the threshold keeps false alarms low instead. Why: fitted weights over the same signals gave the same trade-off, about 79% found at about 4 false alarms per 100 new functions.

## Numbers (2026-12-29)

- Held-out seeds, written after the detector was frozen (9fe38ad): 20 of 34 found (59%); 19 of the 28 that keep the same steps (68%), 1 of the 6 that do the job another way; 0 of 18 new functions named. With this repository's `src/` around them: 21 of 34.
- The two rounds before, each held out when first run: 18 of 34, then about 22 of 36. Both were tuned on since.
- False alarms on real code nobody tuned on, each new function compared with the files before it, judged by hand: Python 3.9's standard library about 10 of 2,325 (0.4%), eslint about 24 of 659 (3.6%, mostly small `isXToken` predicates), typescript-estree 0 of 141. Together about 1.1 per 100 new functions. Per edit it is not measured; many edits add no function. The reviewer, on excalidraw and zulip: 2 to 4 hints per 100 new functions, 1 to 2 of them wrong, about 4 in 10 of the hints read useful.
- Hook bundle 39,955 of 40,000 bytes. Tokens: none until a match, then about 80 to 170.
- Latency on this Mac: `npm run latency` p95 65 ms; on projects of 389, 1,945 and 5,057 files (the index holds 3,000) p95 81, 122 and 123 ms at load 6, and 194 to 206 ms at load 30. After the review fixes only a loaded machine was at hand: p95 158, 247 and 182 ms at load 14 to 21, so the 200 ms is not shown there. While the index fills, the first edits take longer (the reviewer: 130 to 391 ms), and hints are missing until it is full, after 13 edits at 632 files and 35 at 1,371.

## Done

- [x] The detector, the index, the hook, the module, `duplicates.tape` (not recorded).
- [x] The seeded corpus with its numbers pinned in `test/duplicates-corpus.test.ts`; tests that fail without each guard.

## Next step

1. Read CI on draft PR #151; the review of 3be48f3 (pass after fixes) is worked in, its fixes not yet reviewed.
2. The owner answers the open questions and records `duplicates.gif`; then the module's `internal` becomes its `demo`, with the README section.

## Shared-file edits

- Made: `src/hooks/runtime/launch.ts`, `duplicates: 'open'` in `FAILURE_POLICY` (approved); `scripts/hook-latency.mjs`, `scripts/package-files.txt`, `docs/architecture.md`, the golden snapshots of the full preset.
- To make: `modules/presets.json`, the full preset's description: "Medium plus a duplicate check and an opt-in test check before Claude stops."
- To make: `docs/ROADMAP.md`, tick the M4 duplicate checker with the numbers above.

## Gotchas / don't try again

- `readState` refuses a file over 1 MB, so a large index needs more than one state file.
- Fitted weights, shared-weight totals, containment and longer synonym lists each moved the held-out share by at most one or two seeds. More recall needs another signal, not other weights.
- Corpus files need paths outside `fixtures/` and `node_modules/`, which the checker leaves out; `test/duplicates-corpus.ts` gives them such paths.
- Never tune on `heldout`. Whoever does moves it to a new round and writes another.

## Open questions

- For the owner: ship it at 59% found, as an advisory hint, or hold it until another signal reaches 80%? Recommended: ship it in the full preset only, as the plan says, and state the share in the README.
- For the owner: 45 bytes are left under the hook cap, so nearly any growth of the shared runtime fails this build. The reviewer recommends a cap of its own, such as 44,000 bytes, with an ADR-0017 note, over cutting the detector. Two cuts outside this folder would give about 285: the `disclaimer` text in `BRAND` and a leftover pattern in `git.ts`.
