---
'archkeeper': patch
---

The screens say more exactly what happens to your own files:

- `remove` says why archkeeper's lines in `.gitignore` stay, and no longer calls that a change of yours.
- `parts off` takes archkeeper's second version of a file along when you left it as it was, so nothing waits for a part that is off. Its last screen always says first that the part is off.
- The plan of `setup` names every file of yours, and the command that takes the setup out again.
- `parts on` for a part that is on already says so and writes nothing.
