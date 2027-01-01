# Feature: v0.3-inspect-a

Status: done, merged into v0.3 (#185) | Branch: feat/v0.3-inspect-a

## Goal

Slice A of `inspect` (INS-2, ADR-0020 R1, R3, R4 and part of R5 and R6): a view of an untrusted folder that reads inside its bounds, and the loader that builds the hostile recipes. Done when the PR has passed its security review. It merges only after 0.2.0. The owner accepted ADR-0020 on 2026-12-30.

## How to use the view

`inspectView(rootReal)` in `src/cli/inspect-view.ts` gives an `InspectView` (`src/core/inspect/view.ts`):

- `folders`: every folder the walk entered. Ask for each known name in each of them: `read('<folder>/.claude/settings.json')`.
- `below('<folder>/.claude/skills')`: the files and folders there, through links.
- `notChecked()`: ask for it last. Every failed `read` or `below` is already in it, so a caller adds only what it could not parse.
- Paths are the folder's own text, not escaped. `notCheckedProblem` gives the kit's own words for a reason.
- Each read counts against the 32 MiB, a second read of one file too, so read a file once and pass its text on.

## Decisions (never undo without asking)

- 2026-12-29: Links are followed name by name with `readlink`, in a lookup of its own, not with a mode of `lookupIn` as the plan says. Why: `lookupIn` calls `realpath` on the link, which looks up the target wherever it is. On Windows a link to `\\host\share` then opens a connection to a host the folder chose (R1, R3).
- 2026-12-29: An absolute link counts as leading out unless it names the real path of the folder. Why: finding out that `/tmp/x` is `/private/tmp/x` means asking about a path outside. It is "not checked", never clean.
- 2026-12-29: The walk names every link that leaves the folder and every pipe, device or socket, under any name. A link to nothing is named only where a configuration is asked for. Why: R5 lists the first two without a condition; the plan limits the third.
- 2026-12-29: A folder link into `.git/` is "not checked". Why: Claude Code can work in that folder, and the walk never enters `.git/`.
- 2026-12-29: The path cap is 1,024 characters, not the plan's 4,096. Why: macOS takes no longer path, and 50,000 paths of 4,096 characters pass the 192 MB the plan allows.
- 2026-12-29: One cap more: 500,000 names in all link targets together. Why: 50,000 links of 1,000 names each, some leading to the next, would hold the check for over an hour (measured: 500,000 names take 1.3 s).
- 2026-12-29: Entries below configuration folders have a count of their own, of the same size as the walk's. Why: with one count, a folder that uses up the walk would also hide its skills at the root.
- 2026-12-29 (review of #172): Whether a linked folder lies in `.git/` is asked by identity (device and file number), not by name. Why: some file systems take several spellings for one folder, and a real path may keep the link's own.
- 2026-12-29 (review of #172): A link target that is not UTF-8 is "not checked", and on Windows also one with `..` after a name. Why: both can name another place than the text says. The Windows rule is a precaution: how Windows reads such a target was not tried. A test on Windows that shows it reads the names one by one may lift it.
- 2026-12-29 (decided by the manager): 63 links in a row are followed, as Windows does, and a link that needs more, a loop included, is "not checked" under any name. Why: the systems have different limits, so one of them may follow what another refuses.
- 2026-12-29 (recheck of #172): The `.git` check remembers its answer for each folder and never forgets one. Why: asking about every folder above each link again took 9.2 s of processor time for 45,000 links 62 folders down, and now takes 1.8 s; the plan allows 3 s. The caps on entries and link names bound what it keeps.
- 2026-12-29 (recheck of #172): A listed name that holds U+FFFD is "not checked" and not entered. Why: Node.js puts that character in for bytes that are not UTF-8, so two entries can have the same name as text, and only one of them would be found.

## Done

- [x] The view, the walk, the lookup, the caps in one object, and `stillAt` exported from `doctor-view.ts`.
- [x] The recipe loader, and four new recipes: `many-configs`, `dangling-link`, `not-text`, `folded-names`. `with-comments` is slice B's.
- [x] `programsStarted` and `refusingNetwork` moved to `test/offline-spies.ts`.
- [x] Each of 25 guards switched off once: a test fails each time.
- [x] The four points of the security review, with `test/inspect-links.test.ts` and the recipe `folded-git`.
- [x] The two points of the recheck: the time of the `.git` check, and names that stand for two entries.

## Next step

None. Slice E calls `inspectView` with the checks of slices C and D.

## Shared-file edits

For slice F, which owns the map, the README and the changeset:

- `docs/architecture.md`: `src/cli/inspect-view.ts` | An untrusted folder as `inspect` reads it: bounded, inside, no program and no connection | `inspectView`. `src/cli/inspect-walk.ts` | Its walk and the entries below a configuration folder | `walkFolders`, `entriesBelow`. `src/cli/inspect-lookup.ts` | Looks a path up without asking about anything outside | `inspectLookup`. `src/core/inspect/view.ts`, `limits.ts` | The injected view, why a place was not checked, every cap | `InspectView`, `INSPECT_LIMITS`. `test/inspect-recipes.ts` | Builds a hostile recipe in a temp folder | `buildProject`, `recipe`.
- `docs/adr/0020-inspect-threat-model.md`, R4: the path cap, the cap on link names and the 32 MiB, for its author.

## Gotchas / don't try again

- A test of a file swapped after opening needs a swapped-in file of the same size, or the size check hides a missing `stillAt`.
- Making a pipe starts `mkfifo`, so build the recipe before counting programs.

## Open questions

- Known limit: a folder changed by another program while `inspect` runs can still make it look up or list, but not read, a place outside.
