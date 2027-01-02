# repo
# permission presets: setup --permissions strict warns that strict binds the whole team and ends with its Next steps,
# the last of them a rule for auto mode to paste into one's own settings; then the ask rules it wrote. The plan is cut
# off with tail, since both would not fit the frame of 23 rows of 100 columns (docs/mistakes.md, 2026-11-15). fold wraps
# the long rule at word breaks, and 2>&1 gives it the warning too.
# test/permissions-tape.test.ts plays these lines in-process and holds each screen to 22 rows and each Wait+Screen to
# one line its command prints.
# fixture: ts-app
Set TypingSpeed 40ms
Type "{{brand.binName}} setup --yes --permissions strict 2>&1 | tail -n 8 | fold -s -w 98"
Sleep 400ms
Enter
Wait+Screen /request"\]/
Sleep 7s
Type "clear && grep -A 16 'ask' .claude/settings.json"
Sleep 400ms
Enter
Wait+Screen /sudo/
Sleep 5s
