---
name: {{slash.start}}
description: Start a feature with its own MEMORY.md, copied from the template, and make it the active feature.
disable-model-invocation: true
argument-hint: <name>
---

Only when the user asks for it, start the feature named in `$ARGUMENTS`. If no name was given, ask for one.

1. Turn the name into a feature name: lowercase letters and digits joined by single hyphens or single dots, not starting with a Windows device name and a dot, such as `con.`. Keep the dots of a version, as in `v0.1-login`, and use hyphens elsewhere. If `docs/features/<name>/MEMORY.md` already exists, read it fully and resume that feature instead: set `Status: in progress` if it says otherwise. If this is a second worktree, where `.git` is a file that names a `worktrees` folder, and its `Branch:` names another branch than the current one, ask whether to go on with it here, and after a yes write the current branch there. Then go to step 4.
2. Ask the user what "done" means for this feature, in one or two lines, unless the request already says. If the current git branch is the default branch, offer to create a branch for the feature first. If another session works in this folder at the same time, say that `claude --worktree <name>` gives this feature a folder and a session of its own. If the user wants that, stop here and tell them to run `/{{slash.start}} <name>` there.
3. Copy `docs/features/_template/MEMORY.md` to `docs/features/<name>/MEMORY.md`. Fill in the title (`# Feature: <name>`), `Status: in progress | Branch: <branch>` with the current git branch, the **Goal**, and the first concrete action under **Next step**. If the template is missing, write its sections yourself: Goal, Decisions (never undo without asking), Done, Next step, Gotchas / don't try again, and Open questions.
4. Make it the active feature in `{{brand.stateDir}}/local/active-feature`. Read that file first: if it exists and holds anything other than one such feature name, stop and tell the user, since nothing else should be there. Otherwise write `<name>` as its only line. The file is for this machine only, so before you write it, run `git check-ignore {{brand.stateDir}}/local/active-feature`. If this is a git repository and that prints nothing, git would pick the file up: leave it out, and tell the user that `Status: in progress` alone marks the active feature, which works while only one feature says so.
5. Search the codebase for code this feature should reuse, and note it under **Next step** or **Open questions**.
6. Tell the user the goal, the branch and the next step.
