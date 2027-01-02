---
'archkeeper': minor
---

The kit's slash commands have short names: `/new-feature` is now `/start`, `/handoff` is `/save`, `/adr` is `/decide`, `/update-map` is `/map`, and `/doctor-fix` is `/fix`. `update` replaces the old skills. One you changed stays and keeps working under its old name, and one you deleted does not come back. If your project has its own command or skill of a new name, yours stays, the kit's keeps its old name there and says so, and `doctor` lists it. If both names are yours, the kit leaves its skill out. Its texts, such as `AGENTS.md`, still name the new one, which is then your own command: rename yours and run `update` to get the kit's.
