# repo
# Works with other coding agents: --agents answers setup's question in a scripted run, so the tape answers no prompt
# (on the CI renderer, output after a keypress answering a prompt stalled; see docs/mistakes.md). grep keeps setup's
# note per agent, since the whole run with four agents is taller than the frame's 23 rows; cat then shows the
# GEMINI.md it wrote. The fixture copy is a git repository, so setup warns about nothing. npx --yes keeps npx's own
# question before a first download out of the pipe, where nobody would see it.
# fixture: ts-app
Type@30ms "npx --yes {{brand.npmName}} setup --yes --agents codex,cursor,copilot,gemini | grep -A 5 'Other agents'"
Sleep 800ms
Enter
Wait+Screen /do not count on them/
Sleep 6s
Type "cat GEMINI.md"
Sleep 500ms
Enter
Wait+Screen /end agents-import/
Sleep 5s
