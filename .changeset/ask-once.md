---
'archkeeper': patch
---

`init`, `update` and `modules` no longer ask again about the stop check's command once you have agreed to it in this folder on this computer. They still name it under the plan, and ask again when the command, a script in `package.json` or an `.npmrc` changes, and in a new clone. The question about anything else the hooks would run stays as it is.
