---
'archkeeper': minor
---

The slash commands have short names: `/new-feature` is now `/start`, `/handoff` is `/save`, `/adr` is `/decide`, `/update-map` is `/map`, and `/doctor-fix` is `/fix`. `update` replaces the old ones. One you changed stays and keeps working under its old name, and one you deleted does not come back. Where a page of yours, such as `docs/architecture.md`, names a command that is gone, `update` says what to write there. If your project has its own command of a new name, yours stays, archkeeper's keeps its old name there and says so, and `check` lists it. If both names are yours, archkeeper leaves its command out. Its texts, such as `AGENTS.md`, still name the new one, which is then your own command: rename yours and run `update` to get archkeeper's.
