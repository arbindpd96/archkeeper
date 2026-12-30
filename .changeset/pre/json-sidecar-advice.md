---
'archkeeper': patch
---

Beside a `.claude/settings.json` that is a symlink, a folder or not UTF-8 text, `init` and `update` now say to replace it with a regular UTF-8 file or to keep the sidecar. The general advice, to delete the sidecar and run `update`, only made `update` write it again and exit 2 each time.
