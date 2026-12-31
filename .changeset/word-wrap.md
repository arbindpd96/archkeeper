---
'archkeeper': patch
---

In a terminal, long lines of `init`, `update`, `modules enable`, `doctor` and `inspect` now break between words instead of in the middle of one: the module list, a finding's problem and `Why:`, and inspect's `Sandbox:` and `Not looked at:`. Lines people copy from, such as `Try:`, the next steps and the plan, stay in one piece. Output to a pipe or a file and `--json` stay as they were.
