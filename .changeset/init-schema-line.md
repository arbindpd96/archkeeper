---
'archkeeper': patch
---

`init` with a newer archkeeper now moves the `$schema` line of an existing config to that version, as `update` does, so `update --check` passes right after it. A `$schema` of your own stays. If that line names a newer archkeeper than the one that runs, `init` stops and asks you to upgrade, also as `update` does. Where a config holds `$schema` twice, both commands now move the last one, which is the one JSON readers use.
