---
'archkeeper': minor
---

Module manifests take an optional `retired` list: the owned files, such as a hook bundle in `{{brand.hookDir}}`, that a module wrote in an earlier kit version, so `update` can delete each one while it is still as the kit wrote it. A retired path follows the rules of a file target, may name a bundle in the hook folder, and may not name a file that any module of the kit still writes. An optional `retiredEntries` does the same for the blocks (by file and id), the ask and deny rules and the MCP servers (by name) a module no longer writes, which `update` and `uninstall` then remove while unchanged; a retired block may not be in a kit state file, and no module may still write a retired entry. `schema/module.schema.json` describes both.
