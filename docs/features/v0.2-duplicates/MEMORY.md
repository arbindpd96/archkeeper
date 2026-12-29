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

## Done

- [ ] The detector, the index, the hook, the module, the corpus test, the tape.

## Next step

Write `src/hooks/runtime/duplicates/` (tokenizer, function finder, comparison), then tune on this repository's `src/` and a small tuning set. Commit the frozen detector before writing the held-out corpus.

## Shared-file edits

- `src/hooks/runtime/launch.ts`: `duplicates: 'open'` in `FAILURE_POLICY`. `test/hook-bundles.test.ts` fails without it.
- `modules/presets.json`: the full preset's description names the duplicate check.

## Gotchas / don't try again

- `readState` refuses a file over 1 MB, so a large index needs more than one state file.

## Open questions

- For the owner: the duplicate checker is in the full preset only, as the plan recommends.
