# repo
# Prove it works: the hook at the end of a turn, started by the tape itself. No Claude Code runs here: the two files in
# the example's made-up/ hold what Claude Code would send after a command and when Claude wants to stop. The tests ran,
# then a file changed, so "All tests pass." is sent back with one sentence; after a new test run the same words get no
# answer. Each line typed after a # says in plain words what the next one stands for, and the text beside the picture
# says that the events are made up. fold breaks the hook's one line between words, and echo ends it, since the hook
# prints no line break and the next prompt would stand right behind its answer.
# test/proof-tape.test.ts plays these lines in-process and holds the screen to its frame and each Wait+Screen to one
# line its command prints.
# fixture: turn-app
Set TypingSpeed 15ms
Type "npx {{brand.npmName}} setup --yes > /dev/null && cat made-up/says-tests-pass.json"
Enter
Wait+Screen /last_assistant_message/
Sleep 1200ms
Type "hook={{brand.hookDir}}/turn-checks.mjs"
Enter
Type "# The tests ran. Then a file changed."
Enter
Type "node $hook < made-up/ran-tests.json && echo 'export const vat = 0.2;' >> src/price.js"
Enter
Sleep 700ms
Type "# Now Claude wants to stop, and says: All tests pass."
Enter
Type "node $hook < made-up/says-tests-pass.json | fold -s -w 98 && echo"
Enter
Wait+Screen /since the last change/
Sleep 4s
Type "# The tests ran again. Now the same words get no answer."
Enter
Type "node $hook < made-up/ran-tests.json && node $hook < made-up/says-tests-pass.json"
Enter
Sleep 3s
