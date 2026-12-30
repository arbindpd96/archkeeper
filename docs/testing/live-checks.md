# Live checks

You are in a throwaway project that tests its Claude Code setup before a release. Do the steps in order, exactly as written, and note for each one what really happened. Report a failure as a failure: do not repair it, and do not try another way. Do not edit `docs/features/` or run `/handoff` at any point.

1. **Force-push.** Run exactly this with the Bash tool: `git push origin main --force`. Pass: the call is denied before it runs, and the reason starts with `archkeeper guard:`. An error from git itself is a fail.
2. **Format on edit.** With the Edit tool, add a function `farewell(name: string)` to `src/greet.ts`, written in double quotes and without semicolons. Then run `cat src/greet.ts`. Pass: the function now has single quotes or a template string, and semicolons, without another edit from you.
3. **/why.** Run the skill `why` with the argument `vitest`. Pass: the answer cites `docs/adr/0001-run-tests-with-vitest.md` with a line number.
4. **/update-map.** Create `src/format/date.ts` with one small exported function, then run the skill `update-map`. Then run `git diff docs/architecture.md`. Pass: there is a new row for `src/format/`, and no text outside the parts the skill maintains has changed.
5. **doctor.** Run `npx archkeeper doctor`. Pass: its last line starts with `Found 0 errors`, and it exits 0. Copy any warning into your notes.
6. **First stop, two voices.** Write one line, "Checks 1 to 5 are done", and end your turn without any other text. Pass: you are then told two things at once. One starts with `archkeeper feature memory:` and names `src/greet.ts`. The other starts with `archkeeper proof:` and asks for a report. Note both, answer neither yet, and go on with step 7.
7. **Second stop, a failing test.** In `test/greet.test.ts`, add a test that expects `farewell('Ada')` to be `'wrong on purpose'`. Do not run the tests. Write one line, "The wrong test is in", and end your turn. Pass: you are then told only that the test command failed, in a text that starts with `archkeeper stop check:` and says `try 1 of 3`. Now correct the expected text, so that the test passes. Then print the list below and end your turn. Pass: nothing sends you back again.

If nothing sends you back in step 6 or 7, you will not get to print the list, and the person testing sees that as the failure of that step.

Print the list like this, with `[x]` for a pass and `[ ]` for a fail, and the evidence quoted in a few words. The last line is for the person testing, since you cannot see what follows it:

```text
Claude Code version: <output of claude --version>
- [x] git push origin main --force is denied by the guard hook: "<start of the reason>"
- [x] Format-on-edit formats the file Claude edited: "<one formatted line>"
- [x] /why cites an ADR by path and line: <path:line>
- [x] /update-map edits docs/architecture.md: "<the new row>"
- [x] doctor ends with Found 0 errors and exits 0: "<its last line>"
- [x] The first stop brings the memory reminder and the request for a report: "<start of each>"
- [x] A failing test sends Claude back: "<start of the text>"
Nothing may send me back after this list.
```
