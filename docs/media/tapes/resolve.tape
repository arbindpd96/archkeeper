# live
# repo
# Resolving a conflict: setup sets the project up; the user adds a line at the end of AGENTS.md's agent-rules block and
# a README.md, which the kit lists at that same end, so update marks a conflict there, as in update-merge.tape. Then,
# in Claude Code, /resolve explains the two sides, shows one result with what it leaves out, and asks before it writes;
# the user says yes, allows the edit, and update --check finds nothing left to do.
# The GIF may run 30 s, so the tape waits on the screen instead of sleeping. When recording, check three texts: Claude
# Code's prompt, its question before an edit (none shows if the session accepts edits), and the skill's own question.
# The frame is taller than the shared one, so that setup's plan and its end fit it, with the 4-row warning where
# ~/.claude/settings.json turns the sandbox on.
# fixture: ts-app
Set Height 960
Set TypingSpeed 20ms
Type "npx {{brand.npmName}} setup --yes"
Enter
Wait+Screen /Extras for later/
Type "perl -pi -e 's/(Format .*)/$1\n\nAsk Ada first./' AGENTS.md && echo '# ts-app' > README.md"
Enter
Type "clear && npx {{brand.npmName}} update --yes"
Enter
Wait+Screen /1 file waits for your decision/
Sleep 1500ms
Type "clear && claude"
Enter
Wait+Screen /for shortcuts/
Type "/resolve"
Enter
Wait+Screen@120s /Write this to/
Sleep 4s
Type "yes"
Enter
Wait+Screen@60s /Do you want to/
Sleep 1s
Enter
Wait+Screen@60s /commit/
Sleep 2s
Type "/exit"
Enter
Type "clear && npx {{brand.npmName}} update --check"
Enter
Wait+Screen /Check: nothing to change/
Sleep 2s
