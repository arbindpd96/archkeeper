---
'archkeeper': minor
---

Add permission presets. `init --permissions strict` makes Claude Code ask before the common push, publish and release commands, `git reset --hard`, `git clean` and `sudo`, and registers both guards with `onFailure: "block"`, which asks Claude Code 2.1.295 or later to refuse a call when a guard cannot run. This has not been tested live yet. `doctor` warns about an older Claude Code. The default, `normal`, changes nothing.
