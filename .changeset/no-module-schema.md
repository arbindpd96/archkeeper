---
'archkeeper': patch
---

The package no longer holds `schema/module.schema.json`. It describes archkeeper's own part files, and nothing in your project points at it. The schemas of your config, the lock and the `--json` report are still there.
