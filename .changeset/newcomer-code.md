---
'archkeeper': minor
---

Say what changed, for people who did not follow the release. `update` to another version lists above the plan each module it turns on, with one line on what it does and how to turn one off; `--json` has them as `newModules`. `modules enable` for a module that has to stay off, such as `format-on-edit` without a formatter, ends with that and the reason; the config keeps your choice, so a later `update` turns the module on once the project has what it needs. `doctor` gives one warning for all hooks that are only from another version, instead of one each; a hook that someone changed is still an error of its own.
