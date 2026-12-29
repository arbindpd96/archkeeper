---
'archkeeper': minor
---

`doctor` now gives the memory files a score from 0 to 100 and says what to fix first to raise it. An error, a file Claude never gets, a likely secret, an import of a private file and hidden characters each take a fifth of the points left, and any other warning a twentieth. Notes, local findings and the checks of the install take nothing, so a project without the kit can have 100. `--json` has the score with the version of its weights. `doctor --badge` prints the score as a Markdown badge for a README; it makes no network call and writes no file. Files that git ignores do not count, and there is no score where no shared memory file loads at launch. No exit code changes.
