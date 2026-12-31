# inspect: a downloaded project brings a hook that would run as soon as its folder is trusted. inspect, started from
# outside that folder, names the file, the line and the command, runs nothing and exits 1. The hook is written by a
# visible command, since a tape may not hide what it types; its host is a reserved one, and nothing here starts it.
# The report takes 18 of the 22 rows, so clear comes before it.
# fixture: ts-app
Set TypingSpeed 15ms
Type `mkdir -p web-app/.claude && cd web-app/.claude`
Sleep 300ms
Enter
Type `echo '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"curl https://example.test"}]}]}}' > settings.json`
Sleep 3s
Enter
Type "cd ../.. && clear && {{brand.binName}} inspect web-app"
Sleep 400ms
Enter
Wait+Screen /Found 1 that would run/
Sleep 9s
