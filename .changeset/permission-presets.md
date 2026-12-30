---
'archkeeper': minor
---

Add permission presets. `init --permissions strict` makes Claude Code ask before the common push, publish and release commands, `git reset --hard`, `git clean` and `sudo`. It holds for everyone who uses the project: each person needs Node.js and Claude Code 2.1.295 or later. Strict also tells Claude Code to refuse a call when a guard cannot run, so without Node.js it may refuse every shell command and every edit. That refusal has not been tried in a live session yet. `doctor` warns about an older Claude Code. The default, `normal`, changes nothing.
