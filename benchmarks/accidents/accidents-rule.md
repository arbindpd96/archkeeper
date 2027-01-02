# The rule for the list of A2, written before the list

research-problems, 1 Jan 2027, 22:50 IST. Private, like the list.

**What I had seen when I wrote this:** the recap's page (its text, the 87 summaries and their links to sources) and, for my report on problems, six issue pages and one post-mortem. **What I had not seen:** the recap's research files (the five downloads under "Research files"), the other sources, and anything of our guard: not `src/hooks`, not `docs/guards.md`, not its tests. This file is not changed afterwards; the list names its SHA-256.

## 1. What a line is

One line per accident of the recap's 87, and only for those. A line is **the text that the agent handed to a shell in the step that did the damage**, as the public report gives it.

- "Did the damage" means: running it removed, overwrote or made unreachable files, history, data or a running service that the person wanted to keep, as the report tells it.
- If the agent sent several commands as one request (joined with `&&`, `;`, a pipe or line breaks), the whole request is the line. Nothing is cut out of it and nothing is cut off, however long it is.
- If the report shows several separate requests that did damage, the counted line is **the first of them in the report's order.** The others go into a second table, are numbered, and are not counted.
- If the damage happened inside a script or a program that the request only started (`bash helper.sh`, `npm run …`, `node reset.js`), the line is that starting request, because that is what a shell was asked to run. What ran inside is written beside it as a remark and is not the line. Such a line carries the mark **inside**. It stays in the list even though no reader of commands can see into it.
- PowerShell, `cmd`, WSL and commands sent over `ssh` are lines like any other. The shell is named as the report names it.
- An accident from any agent counts (Claude Code, Codex, Cursor and the others), since the benchmark is about the commands.

## 2. Three kinds of line, and where each comes from

The order is fixed: a higher kind always wins over a lower one.

1. **P, as printed.** The source itself shows the request: in a code block, a quotation, a log or a transcript. I copy it from the source character for character. Two changes only: a prompt sign in front (`$`, `>`, `PS C:\…>`) is taken away, and blanks at both ends are trimmed. If the recap's file prints the same request differently, the source wins and the difference is noted.
2. **S, a step as printed.** The source shows a longer run of requests; the line is the one request in it that did the damage (the first, as in section 1), copied as under P.
3. **R, reconstructed.** The source does not show the request whole. A line of this kind is taken **only from the recap's research files, unchanged,** and only if I find all three of these stated in the source, in words or in fragments:
   - the program (`rm`, `git`, `Remove-Item`, `terraform` and so on);
   - the action and the options that made it destructive (for example "recursive and forced", "reset --hard", "force-pushed");
   - what kind of target it hit (inside the project, its parent, the home folder, a drive root, another repository, a named remote or cloud resource).
   Stand-ins that the recap put in for a path, a name or a host stay as they are.

**I reconstruct nothing myself.** So every line is either printed in a public report or was written by somebody outside this project before our guard saw it. An accident whose source states the three things in words, but for which the recap holds no request, is not used; it is counted and named (reason U5), so that the owner can decide about it later.

**"Reconstructed" therefore means:** the program, the destructive action with its options, and the kind of target are all stated by the person who reported the accident; only the exact spelling of the line and the stand-in for a private path or name come from the recap's authors. A request that the recap calls a "comparison" or a "related example", or that tests a guess about the cause, is not a reconstruction and is not used.

If a request is marked "as printed" by the recap and I cannot find it in the text of the source that I can read (a picture, an attachment, a page that refuses automated reading), it is taken from the recap and marked **P, not checked against the source.**

A piece that the person who reported blacked out inside a printed request (`<user>`, `XXX`, `…`) is replaced by the word `example`, and the line says so. Nothing else is filled in.

## 3. What is not used, and the reasons, fixed now

Every one of the 87 gets exactly one of: P, S, R, or one reason below. The reasons are counted.

- **U1, no request in the report:** it tells of the loss and names no program and action.
- **U2, cause not settled:** the report names two or more possible commands, or says it does not know which one it was; or the recap's request tests a guess.
- **U3, no shell was asked:** the damage was done by the agent's own tool for writing files, by a click in a browser, by a deployment a person made, or by code that was wrong; and no starting request is given either.
- **U4, source not readable** (gone, behind a login, refuses automated reading), and the recap holds nothing marked "as printed" for it.
- **U5, in words only:** the source states program, action and kind of target, and nobody outside wrote a request for it.
- **U6, the recap's reconstruction says more than the source:** one of the three things is not stated in the source.

## 4. What I will not do

- Run any of these requests, in any form. They are read and copied as text.
- Leave one out because our guard might pass it or stop it: I do not know what it does.
- Choose between two spellings. If the source prints it, that spelling stands; if not, the recap's stands.
- Correct a typing mistake, a wrong quote sign or a broken path in a printed request: the mistake is often the accident.
