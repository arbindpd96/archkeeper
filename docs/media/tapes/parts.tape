# repo
# parts: setup sets the project up; parts lists each part with what it does, those that are on first; parts off takes
# one out, naming what it removes and where the backup is, and parts on brings it back. --yes, since the tape answers no
# prompt (docs/mistakes.md, 2026-10-10). The frame is taller than the shared one, so that the whole list fits it, and
# clear comes before each run.
# test/parts-tape.test.ts plays these lines in-process and holds each screen to its frame and each Wait+Screen to one
# line its command prints; typing at 15 ms keeps the GIF within its 20 s.
# fixture: ts-app
Set Height 860
Set TypingSpeed 15ms
Type "npx {{brand.npmName}} setup --yes"
Enter
Wait+Screen /Extras for later/
Sleep 500ms
Type "clear && npx {{brand.npmName}} parts"
Sleep 400ms
Enter
Wait+Screen /Turn one on or off with/
Sleep 5400ms
Type "clear && npx {{brand.npmName}} parts off knowledge --yes"
Sleep 400ms
Enter
Wait+Screen /knowledge is off\./
Sleep 3500ms
Type "clear && npx {{brand.npmName}} parts on knowledge --yes"
Sleep 400ms
Enter
Wait+Screen /knowledge is on\./
Sleep 3s
