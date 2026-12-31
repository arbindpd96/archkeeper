---
'archkeeper': patch
---

The duplicate check no longer takes ten words in a function's name for others that start with the same five letters: `check` counted as `checksum`, `notification` as `notify` and `country` as `count`, for example. So it finds copies such as `checkAdmin` and `isAdmin`, and no longer names pairs such as `getCountry` and `getCount` for their names. Its index is built again once.
