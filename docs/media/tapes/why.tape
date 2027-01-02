# live
# repo
# Decisions: setup writes the decision log, the ADR template and the /why and /decide skills; then, in Claude Code,
# /why answers from the project's own records and cites the fixture's ADR by path and line. The fixture copy is a
# git repository with one commit, as a real project is, so setup does not warn that git cannot help, and /why can search the
# commit history when the records do not answer. The GIF may run 30 s, so the tape waits on Claude Code's prompt
# instead of sleeping; check the prompt's text when recording. The frame is taller than the shared one, so that
# setup's plan and its end fit it, with the 4-row warning where ~/.claude/settings.json turns the sandbox on.
# fixture: ts-app
Set Height 960
Type "npx {{brand.npmName}} setup --yes"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type "clear && claude"
Enter
Wait+Screen /for shortcuts/
Type "/why do we test with Vitest"
Enter
Wait+Screen@90s /0001-run-tests-with-vitest\.md:\d+/
Sleep 3s
