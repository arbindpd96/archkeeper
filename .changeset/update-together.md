---
'archkeeper': minor
---

**In a team, update together.** Once one person has updated a project with 0.3.0 and shared it, an older archkeeper stops there with an error and changes nothing. Everyone then uses `npx archkeeper@latest`, and a CI job that pins an older version pins 0.3.0. This holds with and without the plugin.
