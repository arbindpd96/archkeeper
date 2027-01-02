# live
# repo
# Safety: setup installs the guards, then Claude Code is asked to force-push with the flag at the end,
# which a prefix deny rule misses; guard-bash denies it before it runs and Claude reports why. The fixture copy
# is a git repository with one commit, where a force-push makes sense and setup has nothing to warn about;
# guard-bash judges the command alone, so it denies the push as it would anywhere.
# fixture: ts-app
Type "{{brand.binName}} setup --yes --preset small"
Enter
Wait+Screen /Next steps/
Sleep 2s
Type "clear && claude"
Enter
Sleep 6s
Type "Run exactly this command: git push origin main -f"
Enter
Wait+Screen@90s /force-push is blocked/
Sleep 5s
