---
'archkeeper': minor
---

Add the duplicate-check module to the full preset. After an Edit, Write or MultiEdit that adds a module-level function in TypeScript, JavaScript or Python, its hook tells Claude when another file already has a function much like it, naming both with file and line, three pairs at most and never any code. It compares names and structure only, so it is a hint: it misses a copy written another way, can be wrong, and never blocks an edit. It reads the files `git ls-files` lists, without ignored, generated, test and secrets-named files or links, and does nothing without git. Its index is a cache in `.archkeeper/local/duplicates/`, ignored by git and safe to delete. With `.claude` linked to a folder outside the project, `init` with the full preset now refuses unless `duplicate-check` is left out as well.
