---
'archkeeper': minor
---

Make the full preset's stop check a full test guard. While your tests fail it sends Claude back up to three times in one turn, not once, and then lets Claude stop and tells you that the task is not done. It now runs only a command you agreed to: your yes in `init` or `update`, or `--stop-check`, covers the command, every `package.json` script and the project's `.npmrc` as they are then, in that folder on that computer, and when one of them changes the check runs nothing until you agree again. If you already use the stop check, run `update` once in a terminal to agree. A failing run is repeated once, so a flaky test is reported to you instead of sent to Claude. A run that takes too long is killed with the processes it started, also when you interrupt Claude, and on macOS and Linux so is a server the tests leave behind. Lines that look like they hold a secret are left out of what Claude gets. `checks.stopTimeout` is now at most 580 seconds, not 590.
