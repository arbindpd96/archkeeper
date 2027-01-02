# repo
# Update and remove: setup sets the project up; the user then edits a line inside AGENTS.md's agent-rules block
# and adds a README.md, which the kit lists in that block, so the kit's version of the block changes as well. update
# merges its change into the edited block; remove takes out everything else the kit added and keeps the edited block,
# so git status lists only AGENTS.md and README.md. The fixture copy is a git repository, so setup warns about nothing,
# and the tape answers no prompt (docs/mistakes.md, 2026-10-10). The frame is taller than the shared one, so that
# setup's plan and its end fit it, and remove's with git status; clear gives update and remove a screen each. perl edits in place
# alike on macOS and the ubuntu renderer, unlike sed -i.
# test/lifecycle-tape.test.ts plays these lines in-process and holds each screen to its frame, each line to 100 columns
# and each Wait+Screen to one line its command prints; typing at 15 ms keeps the GIF within its 20 s.
# fixture: ts-app
Set Height 860
Set TypingSpeed 15ms
Type "npx {{brand.npmName}} setup --yes --preset small"
Sleep 250ms
Enter
Wait+Screen /Extras for later/
Sleep 500ms
Type "perl -pi -e 's/Never duplicate it/Never copy-paste it/' AGENTS.md && echo '# ts-app' > README.md"
Sleep 250ms
Enter
Sleep 250ms
Type "clear && npx {{brand.npmName}} update --yes"
Sleep 400ms
Enter
Wait+Screen /Updated\. Everything fits/
Sleep 5s
Type "clear && npx {{brand.npmName}} remove --yes; git status --short"
Sleep 400ms
Enter
Wait+Screen /The way back:/
Sleep 5700ms
