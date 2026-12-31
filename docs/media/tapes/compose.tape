# live
# repo
# Works with Superpowers: init writes its files, then asks whether to install the plugin, naming the exact command
# and where it comes from. The answer defaults to no; the tape types y, and Claude Code's own CLI installs it.
# Record it in a throwaway VM or account: it downloads the plugin from GitHub and adds it to ~/.claude/plugins.
# There, start claude once first, which registers Anthropic's plugin marketplace, and have no Superpowers installed
# for the user, or init says that it is already there and asks nothing.
# fixture: ts-app
Type "clear && {{brand.binName}} init --preset medium --with superpowers"
Sleep 800ms
Enter
Wait+Screen /Apply this plan/
Sleep 2s
Enter
Wait+Screen /Install Superpowers now/
Sleep 5s
Type "y"
Wait+Screen@120s /Superpowers is installed/
Sleep 5s
