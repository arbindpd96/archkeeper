# repo
# The lookup list: in the full size a hook lists the project's functions, classes and types with file, line and
# arguments when a session starts, so Claude looks a name up before it writes the function again. No Claude Code runs
# here: the tape starts the hook itself with a made-up event, and the text beside the picture says so.
# test/told-tapes.test.ts plays these lines in-process and holds the screen to its frame and each Wait+Screen to one
# line its command prints.
# fixture: ts-app
Set TypingSpeed 25ms
Type "npx {{brand.npmName}} setup --yes --preset full > /dev/null && ls src"
Enter
Wait+Screen /greet\.ts/
Sleep 500ms
Type `echo 'export const slugify = (text: string) => text.trim();' > src/text.ts`
Enter
Sleep 500ms
Type `echo '{ "hook_event_name": "SessionStart" }' | node {{brand.hookDir}}/duplicates.mjs`
Enter
Sleep 1500ms
Type "cat {{brand.stateDir}}/local/code-index.txt"
Sleep 300ms
Enter
Wait+Screen /\(name: string\)/
Sleep 5s
