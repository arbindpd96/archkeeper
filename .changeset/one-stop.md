---
'archkeeper': minor
---

One hook now speaks when Claude ends a turn, in place of three. It notes which checks ran, and says what it has to say in one message: a test that failed, proof that is missing, a feature's memory to save. When Claude wrote nothing new, it is asked for neither a check nor notes, so your own open edits no longer send it back. For that, a small program now also runs after each shell command, each edit and each tool of an MCP server. Claude waits for it only after a command that failed. `update` takes out the three old hooks and adds the new one. An old hook that you deleted stays out, and one that you changed goes on alone: `update` says how to get the new one.
