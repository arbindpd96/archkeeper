# repo
# check: setup sets the project up; the user then adds an import of a style guide that is not there to CLAUDE.md,
# which Claude Code would skip without a word. check names the file, the line and a fix, scores the memory files 80 of
# 100 and exits 1; once the style guide is written, check finds no error and the score is 100. The edits are visible
# commands, since a tape may not hide what it types. The CI renderer has no claude, so check notes that it could not
# check the version. The score stands on the line of the counts, as no row is left. The frame holds 23 rows of 100
# columns (docs/mistakes.md, 2026-11-15): setup's 19 lines and the three typed lines fill 22, and so do check's 18
# lines, three of which wrap, and the prompt, so clear comes before each run. test/check-tape.test.ts plays these
# lines in-process and holds each screen to 22 rows and each Wait+Screen to one line its command prints.
# The small preset keeps setup's Modules line, which has every module of the preset, within one row.
# fixture: ts-app
Set TypingSpeed 20ms
Type "{{brand.binName}} setup --yes --preset small"
Sleep 400ms
Enter
Wait+Screen /start your first feature/
Sleep 500ms
Type "echo '@docs/style-guide.md' >> CLAUDE.md"
Sleep 400ms
Enter
Type "clear && {{brand.binName}} check"
Sleep 400ms
Enter
Wait+Screen /score 80 of 100/
Sleep 7s
Type "echo 'Use named exports.' > docs/style-guide.md && clear && {{brand.binName}} check"
Sleep 400ms
Enter
Wait+Screen /score 100 of 100/
Sleep 4s
