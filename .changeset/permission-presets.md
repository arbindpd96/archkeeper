---
'archkeeper': minor
---

Add permission presets. `init --permissions strict` makes Claude Code ask before the common push, publish and release commands, `git reset --hard`, `git clean` and `sudo`, and registers both guards with `onFailure: "block"`, so that a call is refused when a guard cannot run. That key needs Claude Code 2.1.295 or later, and `doctor` warns about an older one. The default, `normal`, changes nothing.
