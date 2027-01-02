# What is bothering you?

Find your trouble, and what helps. Most of it works once [your project is set up](../README.md#quick-start), in every size. `check` and `scan` need no setup.

- **Claude says it is done, and it is not.** archkeeper notes which tests and other checks Claude ran. After a larger change without one that passed, or when Claude says "the tests pass" and they did not, it is sent back once. That shows that a check passed, not that the code is right. `npx archkeeper parts on stop-check` also runs your tests itself before Claude stops, if you say yes. [Prove it works](proof.md)
- **Every session costs so many tokens.** Pick the size `small`, which adds the least. `npx archkeeper check` says which of your files have grown too long. The README says [what each size costs](../README.md#measured).
- **Claude forgets what we decided.** Type `/start` for a bigger piece of work and `/save` before you stop. The next session starts with the goal, the decisions and the next step. [Memory](memory-and-decisions.md#feature-memory)
- **It guesses how to build and test my project.** `AGENTS.md` names the commands that `setup` finds in your files, for ten programming languages, and those of a Makefile, justfile or Taskfile. Look at them once: a file can name a command you no longer use. [Commands](features.md#files)
- **Two sessions at once get in each other's way.** Start each with `claude --worktree <name>`, which gives it a folder and a branch of its own, and type `/start` there. From then on, a session in that folder starts with the notes of its own branch. The folder starts from the main branch on your git server, so push your setup there first. In one and the same folder, two sessions can still overwrite each other's work. [Two sessions](memory-and-decisions.md#two-sessions-at-once)
- **My rules file is long, and Claude ignores half of it.** `npx archkeeper check` names lines that are wrong, out of date or say nothing. Then `/fix` drafts the changes, and you approve each one. [Check](check.md#fix-what-it-finds)
- **I am afraid it deletes something.** Many dangerous commands are blocked, such as deleting your home folder. Before others, such as deleting a database, you are asked. It is a safety net, not full protection. [Guards](guards.md)
- **A new colleague, or ten setups in one team.** One person sets the project up and commits the files. Everybody else pulls and has the same rules, commands and checks. In a colleague's first session, Claude says in one sentence where the rules, notes and decisions are. When two people gave two decisions the same number, `npx archkeeper check` finds it. [For a team](check.md#for-a-team)
- **It asks me all the time.** `npx archkeeper setup --permissions relaxed` lets your own build, tests and lint run without a question. You see each command first. [Relaxed](guards.md#relaxed)
- **It writes a function we already have.** In `full`, Claude gets a list of your functions, classes and types with file and line, for TypeScript, JavaScript and Python. It also gets a hint when a new function looks like an old one, but that misses many. In another size, `npx archkeeper parts on duplicate-check` turns both on. [Duplicate check](format-and-tests.md#duplicate-check)
- **A key nearly went into the code.** An edit that seems to hold a secret key is blocked before it is written. It recognises the keys of [number: key-services] services. A key that a shell command writes is not seen. [Secrets](guards.md#guard-secrets)
- **An update of the setup overwrote my changes.** `npx archkeeper update` merges instead. Where you and the new version changed the same lines, it marks them, and `/resolve` helps you choose. [Updates](update-and-remove.md#update)
- **I downloaded a project. Is its setup safe?** Before you open it, run `npx archkeeper scan <folder>` from outside that folder. It lists what would run, be allowed or be sent. It cannot promise that the project is harmless. [Scan](scan.md)

## What it does not solve today

- **Security holes in the code.** Nothing here looks for them by itself. Type `/security-review` in Claude Code before you merge. It reads only what your branch changed, compared with `origin`, so let a person read what matters.
- **Outdated knowledge of a library.** Ask Claude to look up the version you have installed and read its documentation first.
- **Huge changes to review.** Past 400 changed lines you read, once, that parts are easier to review. Nothing makes them smaller for you: ask for one small step at a time, and commit after each.
- **Code that is almost right.** A report or a passed test is no proof. Try the thing yourself before you rely on it.
- **The limit of your plan.** archkeeper cannot raise it. `/usage` in Claude Code shows what you have used.
