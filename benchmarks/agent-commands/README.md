# Commands that Claude Code typed

How often does the kit stop a command that a coding agent really typed? This folder holds the rule, the programs that draw and count, and the numbers. It does not hold the commands: they name people and folders.

**What it is:** Claude Code in public projects, most of them of one company, mostly Go. It says nothing about other agents or other teams.

## Where the commands come from

- From 16 public projects with an MIT licence. 15 of them publish the sessions of their agents beside their code, all in the same form. We found them by searching GitHub for that form, and took every one that had a record and that licence. One more publishes sessions of its author as test data.
- 12 of them are from one company.
- Every record is pinned by its commit, as it stood on 2 January 2027.

**The projects are not named here yet, so nobody outside can draw the lists again or check these numbers.** `lists.json` holds the SHA-256 of the file that names them and of each list. With it we can show later that none of them was changed.

## What counts as a command

- The text that Claude Code gave its tool `Bash`, which is what the guard reads too. Nothing is cut or mended, and what was blacked out before it was published stays so.
- A command that failed or was refused counts, and so does one of a subagent. Sessions of other agents have another form and are left out.
- A row of a session that is no valid JSON is skipped. `draw.mjs` prints how many there are in each project.
- The same text counts once. When two projects hold it, it counts for the one that comes first by name.

## How a list is drawn

1. In each project, the session files are put in the order of the SHA-256 of `<project> <record> <file>`. The first 30 are read.
2. The different commands of a project are put in the order of the SHA-256 of their text.
3. Every project gives the same number, in that order. Where one has fewer, the others share the rest, until there are 2,000.

No command is left out for what it says, and none is added by hand.

**There are two lists.** We read what the guard stopped in the first one, and changed the guard because of it. So the first list cannot judge that change. The second list is drawn from the same pool without the first, and nobody reads it before it is counted. Two commands that we had seen by accident are left out of it; `lists.json` names them by their SHA-256.

## How it is counted

- The guard reads each command as text, with the options of a new project. No command is run.
- It is told the home folder, the project and the working folder of the session. Whether a file existed there, nobody can know, so the number of questions can be a little too low.
- A new project also has fixed rules, such as the one against `rm -rf`. They are applied by our reading of [how Claude Code does it](https://code.claude.com/docs/en/permissions).
- **Each command counts once, as what a person meets:** left alone, asked about or blocked. One that the guard lets through or asks about, and that a fixed rule refuses, is blocked. `fixedRule` says how many of the blocked ones only such a rule refuses.
- Two versions are compared on the second list only. `count.mjs` counts it once: before that count it takes the list only with `--write`, and after it `--write` is refused. If the guard changes after the count, both counts stay.
- `guardSha256` is the sum of the guard that was counted. It is compared with the guard of the release before that is tagged.

## What it does not say

- Both lists come from the same projects, and often from the same sessions. The second one tests the guard on commands nobody read, not on other teams.
- We had counted the whole pool before, in numbers only, so the direction of the result is no surprise to us.
- A command that passes is not proof that it was harmless, and one that is stopped may be stopped rightly.
