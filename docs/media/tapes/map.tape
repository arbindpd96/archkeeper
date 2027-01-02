# live
# repo
# Architecture map: setup seeds docs/architecture.md, its folder table from git ls-files, and installs /map.
# The shell then adds a billing module, so Claude's part is the skill alone: /map adds the module's row to the
# map's Layout table. The fixture copy is a git repository with one commit, so the seeded table lists its folders;
# acceptEdits lets Claude edit the map without a prompt, the skill's allowed-tools let it run git ls-files, and
# format-on-edit leaves the map's Markdown alone, so it shows no hint about the copy's missing prettier and eslint.
# Every line types at 10 ms a key, and a short pause after setup lets its process exit and the prompt return, so no
# key echoes into its output. Before Claude Code starts, the screen holds the typed setup line, setup's 19 lines, the
# one-row shell step and the next prompt, and setup adds a 4-row warning where ~/.claude/settings.json turns the
# sandbox on, so the frame is taller than the shared one. The GIF may run 30 s, so the tape waits on Claude Code's
# screen instead of sleeping; check each pattern when recording, and that Claude does not first ask which feature the
# session is for, which session-start asks while none is active.
# fixture: ts-app
Set Height 700
Type@10ms "{{brand.binName}} setup --yes"
Enter
Wait+Screen /Next steps/
Sleep 300ms
Type@10ms "mkdir src/billing && echo 'export const total = 0;' > src/billing/total.ts"
Enter
Type@10ms "clear && claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type@10ms "/map"
Enter
Wait+Screen@120s /`src\/billing\/` \|/
Sleep 3s
