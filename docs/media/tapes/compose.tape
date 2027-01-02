# live
# repo
# Works with Superpowers and Spec Kit: setup asks before it installs either one, and names the exact commands. Spec Kit
# comes first, before setup plans its own files, and stops in a folder that is not empty until a second yes to --force.
# Every answer defaults to no; the tape types y.
# Record it in a throwaway VM or account: it installs specify with uv, downloads the Superpowers plugin from GitHub and
# adds it to ~/.claude/plugins. There, have uv and claude on PATH, start claude once first, which registers Anthropic's
# plugin marketplace, and have no Superpowers installed for the user, or setup says that it is there and asks nothing.
# fixture: ts-app
Type "clear && {{brand.binName}} setup --preset medium --with superpowers,speckit"
Sleep 800ms
Enter
Wait+Screen /Do you use another coding agent/
Sleep 1s
Enter
Wait+Screen /Install Spec Kit now/
Sleep 5s
Type "y"
Wait+Screen@240s /Spec Kit stopped/
Sleep 5s
Type "y"
Wait+Screen@120s /Apply this plan/
Sleep 2s
Enter
Wait+Screen /Install Superpowers now/
Sleep 5s
Type "y"
Wait+Screen@240s /Superpowers is installed/
Sleep 5s
