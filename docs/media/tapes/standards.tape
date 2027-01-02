# live
# repo
# Standards packs: setup detects TypeScript and writes its rules, each with the paths it is for. The shell shows one
# rule's paths; then, in Claude Code, writing src/config.ts loads the rules, and Claude lets a missing file fail with
# a message that names it instead of returning a default. The last line it prints says so. acceptEdits lets Claude
# write without a prompt. The fixture copy has no node_modules, so format-on-edit may show its one-time hint. The GIF
# may run 30 s, so the tape waits on Claude Code's screen instead of sleeping; check each pattern when recording, and
# that Claude does not first ask which feature the session is for, which session-start asks while none is active.
# The frame is taller than the shared one, so that setup's plan and its end fit it, with the 4-row warning where
# ~/.claude/settings.json turns the sandbox on.
# fixture: ts-app
Set Height 960
Type@10ms "npx {{brand.npmName}} setup --yes"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type@10ms "clear && head -5 {{brand.rulesDir}}/*.md"
Enter
Sleep 2s
Type@10ms "clear && claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type@10ms "Write src/config.ts with loadConfig(path), which reads a JSON file. End with one line that starts with DONE:, saying what happens when the file is missing and which project rule decided it"
Enter
Wait+Screen@120s /DONE: \S/
Sleep 3s
