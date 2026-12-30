---
'archkeeper': patch
---

**In a team, update together.** Once one person has run `update` and shared the result, archkeeper 0.1.0 stops in that project with an error and changes nothing. Everyone then uses `npx archkeeper@latest`, and a CI job that pins 0.1.0 pins 0.2.0. `update` and `init` can now also move the config and the lock to a newer format, after a backup. No format has changed since 0.1.0.
