---
'archkeeper': minor
---

`update --restore <path>` puts back one kit file as the running kit writes it, after backing it up: an owned file or create-only doc you deleted (a create-only doc you changed is rewritten whole, and the backup keeps your version), or the blocks and `.claude/settings.json` or `.mcp.json` entries you deleted from a file, which then leave `removed[]`. Every other path, the config and the rest of the lock stay as they are. It refuses an owned file you changed (move or delete it first), a path the config does not render, a path outside the project and `--check`; with nothing to put back, it says why and exits 0.
