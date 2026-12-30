---
'archkeeper': patch
---

The duplicate check no longer takes a word in a function's name for another that starts with the same five letters: `check` counted as `checksum`, `notification` as `notify` and `country` as `count`. So it finds copies such as `checkAdmin` and `isAdmin`, and no longer names pairs such as `getCountry` and `getCount` for their names. Its index is built again once.
