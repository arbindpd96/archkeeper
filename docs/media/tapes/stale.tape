# live
# repo
# Stale-file alerts: setup seeds docs/architecture.md, and the shell then commits a new billing module that the map does
# not name. When Claude Code starts, session-start's one stale line tells Claude so, and Claude's answer names the
# folder the map lacks. The commit passes an identity and turns signing off, so it needs nothing from the recording
# machine's git config; the map is committed first, since the check looks at what changed after the map's own commit.
# Every line types at 10 ms a key. The GIF may run 30 s, so the tape waits on Claude Code's screen instead of sleeping;
# check each pattern when recording, and that Claude answers instead of first asking which feature the session is for.
# The frame is taller than the shared one, so that setup's plan and its end fit it, with the 4-row warning where
# ~/.claude/settings.json turns the sandbox on.
# fixture: ts-app
Set Height 1020
Type@10ms "npx {{brand.npmName}} setup --yes"
Enter
Wait+Screen /Extras for later/
Sleep 300ms
Type@10ms "alias save='git add -A && git -c user.name=demo -c user.email=demo@example.com -c commit.gpgsign=false commit -qm'"
Enter
Type@10ms "clear && save 'add the map'"
Enter
Type@10ms "mkdir src/billing && echo 'export const total = 0;' > src/billing/total.ts && save 'add billing'"
Enter
Type@10ms "claude"
Enter
Wait+Screen /for shortcuts/
Type@10ms "In one line that starts with STALE:, what does the stale check say about the map?"
Enter
Wait+Screen@90s /STALE: \S/
Sleep 3s
