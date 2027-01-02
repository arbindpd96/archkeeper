# repo
# permission presets: setup --permissions strict warns that strict binds the whole team and ends with its Next steps,
# the last of them a rule for auto mode to paste into one's own settings; then the ask rules it wrote. The frame is
# taller than the shared one, so that the warning, setup's plan and its end fit it.
# test/permissions-tape.test.ts plays these lines in-process and holds each screen to its frame and each Wait+Screen to
# one line its command prints.
# fixture: ts-app
Set Height 1160
Set TypingSpeed 40ms
Type "npx {{brand.npmName}} setup --yes --permissions strict"
Sleep 400ms
Enter
Wait+Screen /Extras for later/
Sleep 7s
Type "clear && grep -A 16 'ask' .claude/settings.json"
Sleep 400ms
Enter
Wait+Screen /sudo/
Sleep 5s
