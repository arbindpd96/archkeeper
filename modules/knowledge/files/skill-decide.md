---
name: {{slash.decide}}
description: Record an architecture decision as a numbered ADR in docs/adr/ and add it to docs/decisions.md.
disable-model-invocation: true
argument-hint: <title>
---

Only when the user asks for it, record the decision `$ARGUMENTS` as an ADR. If no title was given, ask for one.

1. Take the highest number in `docs/adr/` and add one, written with four digits: the first ADR, after `0000-template.md` or in a new folder, is `0001`. A teammate may have taken that number already, so count the files on the main branch too: `git ls-tree --name-only origin/HEAD docs/adr/`. If git does not know `origin/HEAD`, try `origin/` with the name of your main branch, then that name alone. If git knows none of them, go on without it.
2. Copy `docs/adr/0000-template.md` to `docs/adr/<NNNN>-<title>.md`, with the title in kebab-case: lowercase letters, digits and single hyphens. If the template is missing, write its parts yourself: the title `# ADR-<NNNN>: <title>`, a list with Status, Date, Deciders and Supersedes, then the sections Context, Decision and Consequences. Fill in every field and section from the conversation, and ask the user for anything missing. Set `Status: accepted` only when the user has agreed to the decision; otherwise `proposed`.
3. If it replaces an earlier ADR, set that ADR's status, and the status in its row of `docs/decisions.md`, to `superseded by ADR-<NNNN>`.
4. Add a row for it to the table in `docs/decisions.md`: the number linked to the file, the decision in one line, its status and its date. If that file is missing, create it with the heading `# Decisions` and a table with the columns ADR, Decision, Status and Date.
5. Tell the user the new file's path and the decision in one line.
