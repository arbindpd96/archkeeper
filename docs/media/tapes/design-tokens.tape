# Design tokens: tokens validate names the line of a mistyped reference in the project's token file. tokens import then
# takes the design tool's export, lists what it adds, changes and keeps, and the file has no problem left. --yes, since
# a prompt's keypress can stall the CI renderer (docs/mistakes.md, 2026-10-10).
# test/design-tokens-tape.test.ts plays these lines in-process.
# fixture: design-app
Set TypingSpeed 30ms
Type "{{brand.binName}} tokens validate"
Sleep 400ms
Enter
Wait+Screen /Problems: 1/
Sleep 5s
Type "clear && {{brand.binName}} tokens import export.json --yes"
Sleep 400ms
Enter
Wait+Screen /Backup: /
Sleep 7s
