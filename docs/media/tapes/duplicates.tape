# live
# repo
# Duplicate check: the project gets a slugify helper, then Claude is asked for a createSlug function without looking
# around first. The hook names slugify with its file and line, and Claude says so and reuses it. acceptEdits lets
# Claude edit without a prompt. The function is spelled out in the request, so that what Claude writes is near enough
# to the helper to be named; check that when recording, and that Claude does not first ask which feature the session
# is for. The frame is taller than the shared one, so that setup's plan and its end fit it, with the 4-row
# warning where ~/.claude/settings.json turns the sandbox on.
# fixture: ts-app
Set Height 1020
Type@10ms "npx {{brand.npmName}} setup --yes --preset full"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type@10ms `clear && echo "export const slugify = (text: string) => text.trim().toLowerCase().split(' ').join('-');" > src/text.ts`
Enter
Sleep 1s
Type@10ms "claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type@10ms "Without reading other files, write src/post.ts with createSlug(title): trim, lower-case, split on spaces, join with dashes. If a hook then tells you something, act on it and end with one line that starts with REUSED:"
Enter
Wait+Screen@120s /REUSED: \S/
Sleep 3s
