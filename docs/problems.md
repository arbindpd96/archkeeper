# What is bothering you?

Find your trouble, and what helps. Most of it works once [your project is set up](../README.md#quick-start), in every size. `check` and `scan` need no setup.

- **Claude says it is done, and it is not.** A rule asks it to end with what it changed, what it ran and what you can check yourself. `npx archkeeper parts on stop-check` also runs your tests before Claude stops, if you say yes. [Prove it works](proof.md)
- **Every session costs so many tokens.** Pick the size `small`, which adds the least. `npx archkeeper check` says which of your files have grown too long. The README says [what each size costs](../README.md#measured).
- **Claude forgets what we decided.** Type `/start` for a bigger piece of work and `/save` before you stop. The next session starts with the goal, the decisions and the next step. [Memory](memory-and-decisions.md#feature-memory)
- **My rules file is long, and Claude ignores half of it.** `npx archkeeper check` names lines that are wrong, out of date or say nothing. Then `/fix` drafts the changes, and you approve each one. [Check](check.md#fix-what-it-finds)
- **I am afraid it deletes something.** Many dangerous commands are blocked, such as deleting your home folder. Before others, such as deleting a database, you are asked. It is a safety net, not full protection. [Guards](guards.md)
- **A new colleague, or ten setups in one team.** One person sets the project up and commits the files. Everybody else pulls and has the same rules, commands and checks. [For a team](check.md#for-a-team)
- **It asks me all the time.** `npx archkeeper setup --permissions relaxed` lets your own build, tests and lint run without a question. You see each command first. [Relaxed](guards.md#relaxed)
- **It writes a function we already have.** `/map` keeps a list of what exists and where, from the size `medium` on. `npx archkeeper parts on duplicate-check` adds a hint when a new function looks like an old one. It misses many. [Duplicate check](format-and-tests.md#duplicate-check)
- **A key nearly went into the code.** An edit that seems to hold a secret key is blocked before it is written. A key that a shell command writes is not seen. [Secrets](guards.md#guard-secrets)
- **An update of the setup overwrote my changes.** `npx archkeeper update` merges instead. Where you and the new version changed the same lines, it marks them, and `/resolve` helps you choose. [Updates](update-and-remove.md#update)
- **I downloaded a project. Is its setup safe?** Before you open it, run `npx archkeeper scan <folder>` from outside that folder. It lists what would run, be allowed or be sent. It cannot promise that the project is harmless. [Scan](scan.md)

## What it does not solve today

- **Several sessions at once.** They can overwrite each other's work. Start each with `claude --worktree <name>`, which gives it a folder of its own. That folder starts from the main branch on your git server, so push your setup there first.
- **Security holes in the code.** Nothing here looks for them by itself. Type `/security-review` in Claude Code before you merge. It reads only what your branch changed, compared with `origin`, so let a person read what matters.
- **Outdated knowledge of a library.** Ask Claude to look up the version you have installed and read its documentation first.
- **Huge changes to review.** Ask for one small step at a time, and commit after each.
- **Code that is almost right.** A report or a passed test is no proof. Try the thing yourself before you rely on it.
- **The limit of your plan.** archkeeper cannot raise it. `/usage` in Claude Code shows what you have used.
