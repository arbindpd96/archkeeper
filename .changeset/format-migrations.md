---
'archkeeper': patch
---

`update` and `init` can now move `.archkeeper/config.json` and `lock.json` to a newer format, one version at a time, as part of their plan: `--dry-run` shows the config's change, `--check` counts both files, and a backup comes first. Every key you wrote, its value and its place stay. A command that only reads changes neither file, and `doctor` names each one that is in an older format. A file from a newer version is refused as before. No format has changed since 0.1.0, so nothing moves yet.
