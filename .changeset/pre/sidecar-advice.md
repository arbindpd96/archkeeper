---
'archkeeper': patch
---

The advice `init` and `update` print for sidecars now says to run `npx archkeeper update` once you have taken what you want from each and deleted it, before you commit. That run records your choice in `.archkeeper/lock.json`; without it, `update --check` exited 1 on a project whose sidecars were all resolved.
