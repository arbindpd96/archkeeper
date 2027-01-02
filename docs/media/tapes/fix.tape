# live
# repo
# Guided fixes: setup sets the project up; the user adds an import with a wrong path to CLAUDE.md, which Claude Code would
# skip without a word. In Claude Code, /fix explains the finding, drafts the new line and hands it to fix propose.
# Then, back in the terminal, fix shows the diff and asks; the user moves from no, which is preselected, up to yes, and
# check finds no error.
# The GIF may run 30 s, so the tape waits on the screen instead of sleeping. When recording, answer Claude Code's own
# questions before the write and the two commands (none shows if the session allows them), answer the skill if it asks
# which path was meant, and check two texts: Claude Code's prompt, and the question fix asks.
# It answers a prompt with keypresses, which stalled on the CI renderer (docs/mistakes.md, 2026-10-10), so it is only
# ever recorded by a person.
# The frame is taller than the shared one, so that setup's plan and its end fit it, with the 4-row warning where
# ~/.claude/settings.json turns the sandbox on.
# fixture: ts-app
Set Height 960
Set TypingSpeed 20ms
Type "npx {{brand.npmName}} setup --yes"
Enter
Wait+Screen /Extras for later/
Type "echo 'Use named exports.' > docs/style.md && echo '@docs/styel.md' >> CLAUDE.md"
Enter
Type "clear && claude"
Enter
Wait+Screen /for shortcuts/
Type "/fix"
Enter
Wait+Screen@180s /fix --undo/
Sleep 3s
Type "/exit"
Enter
Type "clear && npx {{brand.npmName}} fix"
Enter
Wait+Screen /Write this change/
Sleep 3s
Up
Enter
Wait+Screen /takes this back/
Sleep 2s
Type "clear && npx {{brand.npmName}} check"
Enter
Wait+Screen /All good/
Sleep 2s
