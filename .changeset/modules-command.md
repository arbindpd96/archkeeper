---
'archkeeper': minor
---

Add `modules`, which lists every part of the setup with what it does and whether it is on, and `modules enable <id>` and `modules disable <id>`, which turn one on or off without running `init` again. Both make the change `init --modules` would record in the config, then show the plan, ask, back up and write as `update` does, with `--yes`, `--dry-run`, `--verbose` and `--json`. `disable` keeps every file you changed and says so, and every document you write in, such as decisions and memories. When another module needs the one you turn off, or the one you turn on needs one you left out, it names them and changes nothing without your yes. Turning on `stop-check` asks the question `init` asks before it runs your tests. A mistyped name gets the closest ones.
