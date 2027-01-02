# repo
# Beginner start: setup --guided sets the project up and ends with three plain lines, then the next step it wrote into
# the first task's memory, which the session-start hook puts in front of Claude. --yes takes the default answers, so
# the tape shows no question: on the CI renderer, output after a keypress answering a prompt stalled twice
# (docs/mistakes.md, 2026-10-10). The fixture copy is a git repository, so setup warns about nothing. fold wraps the
# memory at word breaks within the 100 columns, and the last wait names the start of a line, which no wrap splits.
# The frame is taller than the shared one, so that setup's plan and its end fit it.
# fixture: ts-app
Set Height 860
Set TypingSpeed 40ms
Type "npx {{brand.npmName}} setup --guided --yes"
Sleep 600ms
Enter
Wait+Screen /Your notes are in/
Sleep 5s
Type "clear && grep -A 8 '## Next step' docs/features/first-task/MEMORY.md | fold -s -w 98"
Sleep 400ms
Enter
Wait+Screen /4. Save the progress in this file/
Sleep 6s
