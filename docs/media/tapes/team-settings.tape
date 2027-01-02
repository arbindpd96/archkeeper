# repo
# Team settings: setup offers the plugin to everyone on the project. Its first two steps give the two commands and say
# what a teammate is spared: once they trust the folder, Claude Code adds the marketplace, and only the install is left.
# Then the entries setup wrote, which the team commits. --offer-plugin gives the yes that setup asks for on a terminal,
# since a prompt's keypress can stall the CI renderer (docs/mistakes.md, 2026-10-10). grep keeps the plan off the
# screen, and fold wraps at word breaks; the first wait names the start of a line, which no wrap splits.
# test/team-settings-tape.test.ts plays these lines in-process and holds each screen to its frame.
# fixture: ts-app
Set TypingSpeed 25ms
Type "{{brand.binName}} setup --yes --skills plugin --offer-plugin | grep -A 2 'Next steps' | fold -s -w 98"
Sleep 400ms
Enter
Wait+Screen /2. With .claude.settings.json/
Sleep 7s
Type "clear && grep -A 12 extraKnownMarketplaces .claude/settings.json"
Sleep 400ms
Enter
Wait+Screen /enabledPlugins/
Sleep 5s
