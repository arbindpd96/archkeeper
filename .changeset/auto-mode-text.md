---
'archkeeper': minor
---

A run that turns the strict permission preset on ends with a rule for Claude Code's auto mode, to add to `~/.claude/settings.json`: pushing, publishing, releasing or sending files to another machine needs an explicit request. It tells auto mode to be careful with the forms of a command that strict does not ask about. It is no guarantee: pushes to the project's own repository may still go through. The kit only prints it and never writes your own settings.
