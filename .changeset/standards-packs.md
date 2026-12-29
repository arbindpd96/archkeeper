---
'archkeeper': minor
---

Add standards packs for TypeScript/JavaScript and Python to medium and full. `init` picks them by the detected stack and writes short rules to `.claude/rules/archkeeper/`: `javascript.md`, `typescript.md` and `python.md`, on complexity, naming, error handling, types and comments, holding only what a linter cannot check. Each has `paths:`, so Claude Code loads it only with a matching file and nothing is added to every session. Leave a pack out with `--modules=-typescript-rules` or `-python-rules`, or list it under `modules.remove` in `.archkeeper/config.json`. Detection reads only the project's root: where a language lives in a subfolder, name it, as in `--stack ts,python`. `update`, `uninstall` and `doctor` treat the rules as the kit's other files: an edited one is never overwritten or removed. In a project already set up at medium or full, the next `update` adds them. With `.claude` linked to a folder outside the project, leave the pack out as well.
