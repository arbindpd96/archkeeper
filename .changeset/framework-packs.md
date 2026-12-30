---
'archkeeper': minor
---

Add standards packs for React, Next.js, Django and FastAPI to medium and full. `init` and `update` pick them by what the project itself depends on, read as text from the root's `package.json`, `pyproject.toml` and `requirements.txt` or `.in`, and write `react.md`, `nextjs.md`, `django.md` or `fastapi.md` to `.claude/rules/archkeeper/`. Each has `paths:`, so nothing is added to every session. Development groups, optional extras, lockfiles, compiled requirements and files such as `requirements-dev.txt` do not count: when it is unsure, the kit adds no pack. Where a framework lives in a subfolder, name its pack, as in `--modules=+react-rules`; leave one out with `--modules=-react-rules` with `init`, or with `modules disable <id>` in a project that is already set up. `docs/packs.md` shows how to write a pack for another framework without code.
