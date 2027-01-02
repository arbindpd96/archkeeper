# hero
# repo
# Quick start: setup detects the stack and its tools, shows the plan and writes the setup; then the Commands
# table it wrote into AGENTS.md from the project's own scripts. Paced to be read: the plan stays up 10 s and
# the table 7 s, inside the 30 s hero cap. The frame is taller than the shared one, so that setup's plan and its end
# fit it without scrolling. The fixture copy is a git repository, as a real project is, so setup has nothing to warn
# about.
# The tape answers no prompt: on the CI renderer, output after a keypress answering a prompt stalled twice.
# fixture: ts-app
Set Height 860
Set TypingSpeed 75ms
Type "npx {{brand.npmName}} setup --yes"
Sleep 800ms
Enter
Wait+Screen /Extras for later/
Sleep 10s
Type "clear && grep -A 7 '## Commands' AGENTS.md"
Sleep 600ms
Enter
Wait+Screen /npm run format/
Sleep 7s
