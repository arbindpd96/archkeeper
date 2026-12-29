# live
# repo
# Standards packs: init detects TypeScript and writes its rules, each with the paths it is for. The shell shows one
# rule's paths; then, in Claude Code, writing src/config.ts loads the rules, and Claude lets a missing file fail with
# a message that names it instead of returning a default. The last line it prints says so. acceptEdits lets Claude
# write without a prompt. The fixture copy has no node_modules, so format-on-edit may show its one-time hint. The GIF
# may run 30 s, so the tape waits on Claude Code's screen instead of sleeping; check each pattern when recording, and
# that Claude does not first ask which feature the session is for, which session-start asks while none is active.
# Record with sandbox.enabled unset or false in ~/.claude/settings.json, the one settings file that reaches the copy:
# while it is on, init adds its 4-row sandbox warning and the screen before clear scrolls.
# fixture: ts-app
Type@10ms "{{brand.binName}} init --yes"
Enter
Wait+Screen /Next steps/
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
