# live
# repo
# Prove it works: setup installs the proof rule and its Stop hook. In Claude Code, Claude changes greet() and answers
# with DONE alone, as it was told; proof-stop finds none of the report's labels and asks for it once, and Claude ends
# with what changed, what it ran and what to check. The kit asks for the report and does not check it. The fixture
# copy is a git repository with one commit, which the hook needs to see the change; feature memory is left out, so
# Claude does not first ask which feature the session is for and memory-stop has nothing to ask. acceptEdits lets
# Claude edit without a prompt. The GIF may run 30 s, so the tape waits on Claude Code's screen instead of sleeping;
# check each pattern when recording, since the first one is the hook's own sentence as Claude Code shows it.
# The frame is taller than the shared one, so that setup's plan and its end fit it.
# fixture: ts-app
Set Height 860
Type@10ms "npx {{brand.npmName}} setup --yes --preset small --parts -feature-memory"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type@10ms "clear && claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type@10ms "In src/greet.ts, make greet() end with two exclamation marks. Run nothing and answer only DONE"
Enter
Wait+Screen@120s /files changed, so before you stop/
Wait+Screen@120s /Check it yourself:? \S/
Sleep 3s
