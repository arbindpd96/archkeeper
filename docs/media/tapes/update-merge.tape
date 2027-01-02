# repo
# update merging: setup sets the project up; the user then edits a line inside AGENTS.md's agent-rules block, adds one
# at its end, and adds a README.md, which the kit lists at that same end. update keeps the first edit and marks the
# second as a conflict, with the user's lines, the old ones (none here) and the kit's; the user keeps both sides by
# deleting the marker lines, and update --check then finds nothing left to do. The edits are visible commands, since a
# tape may not hide what it types, and perl edits in place alike on macOS and the ubuntu renderer, unlike sed -i. The
# frame is taller than the shared one, so that setup's plan and its end fit it, and clear comes before each run.
# test/update-merge-tape.test.ts plays these lines in-process and holds each screen to its frame and each Wait+Screen
# to one line its command prints; typing at 15 ms keeps the GIF within its 20 s.
# fixture: ts-app
Set Height 860
Set TypingSpeed 15ms
Type "npx {{brand.npmName}} setup --yes --preset small"
Enter
Wait+Screen /Extras for later/
Sleep 500ms
Type "perl -pi -e 's/Never duplicate it/Never copy it/;s/(Format .*)/$1\n\nAsk Ada first./' AGENTS.md"
Enter
Sleep 300ms
Type "echo '# ts-app' > README.md && clear && npx {{brand.npmName}} update --yes"
Sleep 300ms
Enter
Wait+Screen /1 file waits for your decision/
Sleep 4500ms
Type "clear && grep -A 9 '<<<<<<<' AGENTS.md"
Sleep 300ms
Enter
Sleep 3100ms
Type "perl -ni -e 'print unless /^[<|=>]{7}/' AGENTS.md"
Enter
Sleep 300ms
Type "clear && npx {{brand.npmName}} update --check"
Sleep 300ms
Enter
Wait+Screen /Check: nothing to change/
Sleep 1800ms
