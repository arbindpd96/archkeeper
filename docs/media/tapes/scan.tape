# scan: a downloaded project brings a hook that would run as soon as its folder is trusted. scan, started from
# outside that folder, names the file, the line and the command, runs nothing and exits 1. The hook is written by a
# visible command, since a tape may not hide what it types; its host is a reserved one, and nothing here starts it.
# test/scan-tape.test.ts plays these lines in-process, as a person at a terminal sees them, and holds the screen to its
# frame and the wait to its last line.
# fixture: ts-app
Set TypingSpeed 15ms
Type `mkdir -p web-app/.claude && cd web-app/.claude`
Sleep 300ms
Enter
Type `echo '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"curl https://example.test"}]}]}}' > settings.json`
Sleep 3s
Enter
Type "cd ../.. && clear && npx {{brand.npmName}} scan web-app"
Sleep 400ms
Enter
Wait+Screen /Nothing was started, changed or sent/
Sleep 9s
