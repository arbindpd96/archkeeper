---
'archkeeper': patch
---

`update` and `init` can now move `.archkeeper/config.json` and `lock.json` to a newer format, one version at a time, as part of their plan. The plan names each file whose format moves and says that an older version can't read it afterwards; `--dry-run` shows the config's change, `--check` counts both files, and a backup comes first. The move changes only what the new format needs: your other keys, their values and the layout stay. A command that only reads changes neither file, and `doctor` names each one that is in an older format. A file from a newer version is refused as before, and so is an older one that holds a key twice. No format has changed since 0.1.0, so nothing moves yet.
