# live
# repo
# Skills from the plugin: setup sets the project up with the skills in it, then setup --skills plugin takes the unchanged
# copies out and prints the two commands that add the marketplace and install the plugin. The user runs both, and
# check finds nothing. Then, in Claude Code, the why skill answers under the plugin's name.
# Record it in a throwaway VM or account, after a release has put the plugin on main: the commands download it from
# GitHub and add it to ~/.claude/plugins. When recording, check the waits after the two commands and in Claude Code
# against what they really print; nobody has run them yet.
# The frame is taller than the shared one, since the plan and the warning fill more than 23 rows.
# fixture: ts-app
Set Height 760
Set TypingSpeed 20ms
Type "{{brand.binName}} setup --yes"
Enter
Wait+Screen /start your first feature/
Type "clear && {{brand.binName}} setup --yes --skills plugin"
Enter
Wait+Screen /Each person adds the plugin/
Sleep 4s
Type "clear && claude plugin marketplace add arbindpd96/{{brand.npmName}}"
Enter
Wait+Screen@60s /[Ss]uccessfully added/
Type "claude plugin install {{brand.pluginName}}@{{brand.marketplaceName}} --scope local"
Enter
Wait+Screen@60s /[Ss]uccessfully installed/
Sleep 1s
Type "clear && {{brand.binName}} check"
Enter
Wait+Screen /Memory files score/
Sleep 2s
Type "clear && claude"
Enter
Wait+Screen /for shortcuts/
Type "/{{brand.pluginName}}:why vitest"
Enter
Wait+Screen@120s /recorded/
Sleep 4s
