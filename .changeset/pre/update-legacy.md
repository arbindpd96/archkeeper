---
'archkeeper': minor
---

`update` moves a project set up under an earlier name of the kit to the current names: the state folder with its config, lock, base blobs and backups, the hook bundles the lock lists, every managed block's markers, the hook paths in `.claude/settings.json` (your other changes to a registration kept), and each sidecar the kit wrote, as it is. A sidecar you edited and files the kit did not write stay where they are, and the plan lists them, with the moves by folder. While the state is still under the earlier name, `update --restore` asks you to run `update` first.
