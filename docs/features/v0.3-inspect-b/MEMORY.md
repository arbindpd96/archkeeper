# Feature: v0.3-inspect-b

Status: in progress | Branch: feat/v0.3-inspect-b (on feat/v0.2-integration, with docs/adr-0020-inspect-threat-model merged in)

## Goal

Slice B of `inspect` (v0.3 M5, INS-2, ADR-0020): text of a hostile folder is shown escaped, masked, cut and counted, and its JSON and frontmatter are read strictly or not at all. Done means the recipes escapes, forged-lines, secrets, flood, speaks-to-agent, two-readers and deep-json hold on their texts, for the terminal and for `--json`.

## Decisions (never undo without asking)

- 2026-12-29: Shown text is escaped as in a JSON string, so `"` and `\` get a backslash too. Why: the report prints it in quotes, and text that could close them could forge the kit's words behind it.
- 2026-12-29: A URL inside a command is hidden from its path to the next space, shell operators included, and the number of characters left out counts them. Why: a query may hold `;` or `&`, and R8 never prints one; the count says that something is there.
- 2026-12-29: `shown` in `src/core/doctor/fix-text.ts` stays as it is; the plan wanted it to share a function. Why: inspect cuts character by character, never inside an escape, and masks URLs, so nothing is left to share, and #152 and #161 change that file.
- 2026-12-29: Frontmatter that YAML itself would refuse or cut is "not checked" too, beyond the plan's list: a comment, `: ` inside a plain value, a lone carriage return, `---` inside a line, a key that continues a value. Why: a lenient reader and a strict one differ there.
- 2026-12-29: One JSON reader, not two in a row. Why: 1.5 million random texts found none that jsonc-parser takes in strict mode and JSON.parse refuses, so the second could not be tested; a property test holds the two together.
- 2026-12-29: Within a kind, the kit's own hooks are listed last. Why: they must not push anything else off the list of 100.
- 2026-12-29: After the review, the files of the root are listed first, then those of each folder by its depth, and `leftOut` counts per file what is not listed. Why: the root's own files matter most.
- 2026-12-29: After the review, a host is shown in ASCII alone, a path is in quotes unless it is plain ASCII, and `hidesCommand` says that the part left out of a URL may hold another command. Why: a person judges by these three, so each has one clear form.
- 2026-12-29: Frontmatter that is not read says that nothing in it was read, and names the known keys it saw. `Unread` carries no body. Why: slice D searches the whole file for commands anyway, so a body would be a second way to the same text.
- 2026-12-29: After the recheck, the folders of the other agents count for the depth as `.claude/` does, by their whole name, and `filesNotNamed` counts the files that `leftOut` has no room for. Why: the root's files come first, whichever agent they are for.
- 2026-12-29: After the recheck, a word of a text that holds a dot is shown in ASCII alone. Why: programs take a host without a scheme. A path is not: it is no host.

## Done

- [x] `finding.ts`, `shown.ts`, `strict-json.ts`, `frontmatter.ts` and `listing.ts` in `src/core/inspect/`, with three test files and the recipe `with-comments`.
- [x] Each of the 35 guards switched off once: its test file failed every time. The same for the 20 of the review fixes.

## Next step

A short recheck of the review fixes. Slice E prints a finding's text with `inQuotes`, passes `hidesCommand` on, and prints `leftOut` and `filesNotNamed`.

## Shared-file edits

- `test/fixtures/inspect/README.md`, R5 row: add `with-comments`. Slice A adds recipes to the same table.
- `docs/architecture.md`, by slice F: a row for `src/core/inspect/`.
- `src/core/inspect/limits.ts` (slice A): `MAX_SHOWN` and `MAX_LISTED` are here in `shown.ts` and `listing.ts`, and each function takes the cap as a parameter.
- `test/inspect-recipes.ts` (slice A): it can replace `test/inspect-texts.ts`, which only reads a recipe's text.

## For slices C to F

- Folder text goes into a finding's `file` (raw) and `text` (from `shownText` or `shownUrl`), never into `problem`, `why` or `fix`.
- `shownUrl` is for a value that is a URL, such as `ANTHROPIC_BASE_URL`; `shownText` is for everything else. Values of `env` entries and headers are never passed to either, only their names.
- A field with `nested` lines has a value that nobody read: treat it as unknown, not as empty.
- Print a text with `inQuotes`, after a label.
- Read one file at a time and let it go: a 1 MiB file of small objects takes most of the 192 MB heap.

## Gotchas / don't try again

- The secret guard refuses a literal login in a URL in a test, so `withLogin` in `test/inspect-shown.test.ts` puts it in at run time.
- `escapeUnprintable` writes a character above U+FFFF as its first half only, so tag characters are escaped here.

## Open questions

- `description: >-` and `argument-hint: [topic]` are common in honest skills and "not checked", as the plan says. Recommended: measure on real projects in slice D before widening the reader.
- A login or query in an address without a scheme, such as `example.test/?key=…`, is only hidden when it has the shape of a token.
