# Prove it works

"Done, everything works" can come from an agent that ran nothing. Every preset adds a short rule to `AGENTS.md` that asks every AI tool that reads the file to end a task with a report:

```text
What changed: src/cart/total.ts rounds each line before it sums; one new test.
What I ran: npm test -- cart: 14 passed. npm run typecheck: no errors.
Check it yourself: put items priced 0.10 and 0.20 in the cart; the total reads 0.30.
```

In Claude Code a hook also asks for the report when both are true:

- Files changed since your last commit, other than docs and the kit's own.
- Claude's last message has none of the three labels.

It asks once for each set of changed files. After a failed test run of the stop check, Claude is asked for the report again, also when you said no before.

## Known limits

**archkeeper asks for proof; it does not check it.** The hook looks only for the labels, so a report can still be incomplete or wrong. Run the "Check it yourself" step.

The hook needs a git repository with at least one commit, and stays quiet where the repository's own config makes git run a filter. It does not see:

- work Claude committed before it stopped
- most edits inside a folder git does not track yet
- further edits to files it already asked about

It counts your own uncommitted edits too. The labels are in English, so a report in another language gets one extra request for each set of changes.

## Leave it out

```bash
npx archkeeper init --modules -proof
```
