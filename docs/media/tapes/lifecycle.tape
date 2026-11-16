# repo
# Update and uninstall: init sets the project up; the user then edits a line inside AGENTS.md's agent-rules block
# and adds a README.md, which the kit lists in that block, so the kit's version of the block changes as well. update
# keeps the edited block, writes the kit's version of the file to a sidecar and exits 2; uninstall removes everything
# else the kit added and keeps the edited block, so git status lists only AGENTS.md and README.md. The fixture copy is
# a git repository, so init warns about nothing, and the tape answers no prompt (docs/mistakes.md, 2026-10-10). The
# frame holds 23 rows of 100 columns (docs/mistakes.md, 2026-11-15): init's 19 lines and the three typed lines fill
# 22, then clear gives update's 21 lines, and uninstall's 19 with git status's 2, a screen each. perl edits in place
# alike on macOS and the ubuntu renderer, unlike sed -i. test/lifecycle-tape.test.ts plays these lines in-process and
# holds each screen to 22 rows, each line to 100 columns and each Wait+Screen to one line its command prints; typing
# at 20 ms keeps the GIF within its 20 s.
# fixture: ts-app
Set TypingSpeed 20ms
Type "{{brand.binName}} init --yes"
Sleep 400ms
Enter
Wait+Screen /start your first feature/
Sleep 1500ms
Type "perl -pi -e 's/Never duplicate it/Never copy-paste it/' AGENTS.md && echo '# ts-app' > README.md"
Sleep 400ms
Enter
Type "clear && {{brand.binName}} update --yes"
Sleep 400ms
Enter
Wait+Screen /Review the sidecars/
Sleep 4s
Type "clear && {{brand.binName}} uninstall --yes; git status --short"
Sleep 400ms
Enter
Wait+Screen /--force removes what you changed/
Sleep 5s
