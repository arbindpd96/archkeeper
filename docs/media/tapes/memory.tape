# live
# repo
# Feature memory: setup installs the memory hooks and /start. In Claude Code, /start starts a feature's
# MEMORY.md and makes it the active feature; /compact runs pre-compact, which saves a snapshot, and then
# session-start injects the memory again, so the first answer after compaction resumes at the recorded Next step.
# The fixture copy is a git repository with one commit on main, as a real project is, so pre-compact's snapshot and
# the Stop hook have git to read. The tape starts the feature's branch before Claude Code, since /start offers
# one on the default branch and the tape would stop at that question; acceptEdits lets /start write its two
# files without a prompt. The GIF may run 30 s, so the tape waits on Claude Code's screen instead of sleeping; check
# each pattern when recording. The frame is taller than the shared one, so that setup's plan and its end fit it.
# fixture: ts-app
Set Height 860
Type "npx {{brand.npmName}} setup --yes --preset small"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type "clear && git switch -c greet-shout && claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type "/start greet-shout: done means greet() can shout the name in capitals"
Enter
Wait+Screen@120s /Next step/
Type "/compact"
Enter
Wait+Screen@180s /Compacted/
Type "In one line that starts with RESUME:, where do we resume?"
Enter
Wait+Screen@90s /RESUME: \S/
Sleep 3s
