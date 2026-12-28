---
'archkeeper': patch
---

Beside a `.claude/settings.json` that is a symlink, `init` and `update` now say to replace the link with a regular file or to keep the sidecar. The general advice, to delete the sidecar and run `update`, only made `update` write it again and exit 2 each time.
