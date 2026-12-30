# repo
# modules: init sets the project up; modules lists each part with what it does and whether it is on, here without the
# coding rules, the agents and design-system, since the whole list would not fit the frame; modules disable takes one
# out, naming what it removes and where the backup is, and modules enable brings it back. The frame holds 23 rows of
# 100 columns (docs/mistakes.md, 2026-11-15), so clear comes before each run, and the tape answers no prompt
# (docs/mistakes.md, 2026-10-10). The list fills its frame: one more module needs one more left out. fold wraps it at
# word breaks.
# test/modules-tape.test.ts plays these lines in-process and holds each screen to 22 rows and each Wait+Screen to one
# line its command prints; typing at 20 ms keeps the GIF within its 20 s.
# fixture: ts-app
Set TypingSpeed 20ms
Type "{{brand.binName}} init --yes"
Enter
Wait+Screen /start your first feature/
Sleep 500ms
Type "clear && {{brand.binName}} modules | grep -vE '[a-z]-rules|agents  |design-s' | fold -s -w 99"
Sleep 400ms
Enter
Wait+Screen /stop-check/
Sleep 5500ms
Type "clear && {{brand.binName}} modules disable knowledge --yes"
Sleep 400ms
Enter
Wait+Screen /Restart Claude Code/
Sleep 3500ms
Type "clear && {{brand.binName}} modules enable knowledge --yes"
Sleep 400ms
Enter
Wait+Screen /Restart Claude Code/
Sleep 3s
