---
'archkeeper': patch
---

`doctor` no longer says that a path is gone when the same line names the folder that holds it, as in "add it to `src/strings.ts`, then build from `app/`". A link that leads nowhere is still reported, and the advice now says where to point it when the file is in another folder.
