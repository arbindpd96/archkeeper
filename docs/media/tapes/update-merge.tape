# repo
# update merging: setup sets the project up; the user then edits a line inside AGENTS.md's agent-rules block, adds one
# at its end, and adds a README.md, which the kit lists at that same end. update keeps the first edit and marks the
# second as a conflict, with the user's lines, the old ones (none here) and the kit's; the user keeps both sides by
# deleting the marker lines, and update --check then finds nothing left to do. The edits are visible commands, since a
# tape may not hide what it types, and perl edits in place alike on macOS and the ubuntu renderer, unlike sed -i. The
# frame holds 23 rows of 100 columns (docs/mistakes.md, 2026-11-15), so clear comes before each run.
# test/update-merge-tape.test.ts plays these lines in-process and holds each screen to 22 rows and each Wait+Screen to
# one line its command prints; typing at 20 ms keeps the GIF within its 20 s.
# The small preset keeps setup's Modules line, which has every module of the preset, within one row.
# fixture: ts-app
Set TypingSpeed 20ms
Type "{{brand.binName}} setup --yes --preset small"
Enter
Wait+Screen /start your first feature/
Sleep 500ms
Type "perl -pi -e 's/Never duplicate it/Never copy it/;s/(Format .*)/$1\n\nAsk Ada first./' AGENTS.md"
Enter
Sleep 300ms
Type "echo '# ts-app' > README.md && clear && {{brand.binName}} update --yes"
Enter
Wait+Screen /1 file waits for your decision/
Sleep 5s
Type "clear && grep -A 9 '<<<<<<<' AGENTS.md"
Enter
Sleep 3500ms
Type "perl -ni -e 'print unless /^[<|=>]{7}/' AGENTS.md"
Enter
Sleep 300ms
Type "clear && {{brand.binName}} update --check"
Enter
Wait+Screen /Check: nothing to change/
Sleep 2s
