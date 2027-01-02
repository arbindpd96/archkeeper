# repo
# check-audit: a project that was never set up. Its CLAUDE.md imports a folder, which Claude Code skips without a word;
# check says so, with the line and a fix. Once one file is imported, check finds nothing to correct, and git shows that
# CLAUDE.md is the only new file: check installed and wrote nothing. test/check-audit-tape.test.ts plays these lines
# in-process and holds each screen to 22 rows and each Wait+Screen to one line its command prints.
# fixture: ts-app
Set TypingSpeed 20ms
Type "echo '@docs/adr' > CLAUDE.md && npx {{brand.npmName}} check"
Sleep 400ms
Enter
Wait+Screen /95 of 100/
Sleep 7500ms
Type "echo '@docs/adr/0001-run-tests-with-vitest.md' > CLAUDE.md && clear && npx {{brand.npmName}} check"
Sleep 400ms
Enter
Wait+Screen /No errors or warnings/
Sleep 3s
Type "git status --short"
Sleep 400ms
Enter
Wait+Screen /\?\? CLAUDE/
Sleep 2s
