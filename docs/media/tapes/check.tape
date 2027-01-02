# repo
# check: setup sets the project up; the user then adds an import of a style guide that is not there to CLAUDE.md,
# which Claude Code would skip without a word. check names the file, the line and a fix, scores the memory files 80 of
# 100 and exits 1; once the style guide is written, check finds no error and the score is 100. The edits are visible
# commands, since a tape may not hide what it types. The frame is taller than the shared one, so that setup's plan and
# its end fit it, and clear comes before each check. test/check-tape.test.ts plays these lines in-process and holds
# each screen to its frame and each Wait+Screen to one line its command prints.
# fixture: ts-app
Set Height 860
Set TypingSpeed 15ms
Type "npx {{brand.npmName}} setup --yes --preset small"
Sleep 400ms
Enter
Wait+Screen /Extras for later/
Sleep 500ms
Type "echo '@docs/style-guide.md' >> CLAUDE.md"
Sleep 400ms
Enter
Type "clear && npx {{brand.npmName}} check"
Sleep 400ms
Enter
Wait+Screen /80 of 100/
Sleep 7s
Type "echo 'Use named exports.' > docs/style-guide.md && clear && npx {{brand.npmName}} check"
Sleep 400ms
Enter
Wait+Screen /All good/
Sleep 4s
