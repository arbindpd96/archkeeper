# live
# repo
# Agents: a one-line change lets in people over 18, though its goal says 18 and over. The plugin's reviewer, which may
# only read, finds that and names the line. The change is typed in view, since a tape may not hide what it types. The
# session runs as the reviewer itself (claude --agent), not through a second agent, to stay within the GIF's 30 s.
# The plugin must be installed for the user before recording; the tape does not show it, since plugin.tape does.
# The first wait is for Claude Code's prompt, the second for a finding with its line, which nothing typed here
# contains. Nobody has recorded this yet: check both against what Claude Code prints.
# fixture: ts-app
Set TypingSpeed 25ms
Type "echo 'export const mayJoin = (age: number) => age > 18;' > src/join.ts"
Sleep 1s
Enter
Type "clear && claude --agent {{brand.pluginName}}:reviewer"
Enter
Wait+Screen /for shortcuts/
Type "Goal: people aged 18 and over may join. Review the new file src/join.ts"
Sleep 500ms
Enter
Wait+Screen@90s /join\.ts:\d+/
Sleep 6s
