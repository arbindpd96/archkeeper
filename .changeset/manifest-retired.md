---
'archkeeper': minor
---

Module manifests take an optional `retired` list: the owned files, such as a hook bundle in `{{brand.hookDir}}`, that a module wrote in an earlier kit version, so `update` can delete each one while it is still as the kit wrote it. A retired path follows the rules of a file target, may name a bundle in the hook folder, and may not name a file that any module of the kit still writes. `schema/module.schema.json` describes it.
