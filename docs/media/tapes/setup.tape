# hero
# repo
# Quick start, as a person sees it: setup asks for the size, shows its plan in a few rows, builds its gate while it
# writes, and ends with its steps. Enter takes both answers that are picked. Typing and sleeps take 17 s, so the GIF
# stays within 20 s. Each question and its plan fit the frame; of the last screen the top of the gate scrolls away.
# The fixture copy is a git repository, as a real project is, so the plan says nothing about git.
# It answers questions with keypresses, after which output stalled twice on the CI renderer (docs/mistakes.md,
# 2026-10-10). If that happens again, take the version with --yes back, which the commit before this one has.
# fixture: ts-app
Set TypingSpeed 75ms
Type "{{brand.binName}} setup"
Sleep 600ms
Enter
Wait+Screen /all that, and test and double-code checks/
Sleep 3500ms
Enter
Wait+Screen /Show every file/
Sleep 5s
Enter
Wait+Screen /Extras for later/
Sleep 6500ms
