---
'archkeeper': minor
---

New command `inspect <folder>`: it lists what the Claude Code setup of a downloaded project would run, allow or send, before you open it. It names hooks, MCP servers, permissions, plugins, skills, agents and settings it does not know, each with its file and line, and files of other agents by name. It starts no program, opens no connection and writes nothing. Run it from outside the folder. It never says that a project is safe: it judges nothing and does not look at the code. It exits 0 only when it read everything it looks at in full and found nothing, else 1; `--json` prints one line, with `complete` to tell an unfinished check from a finding.
