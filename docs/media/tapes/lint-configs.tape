# repo
# Linter configs: the project has an eslint.config.js, so a dry run only prints the kit's settings as a diff, with how
# to take them over. The user then removes that file, and setup creates eslint.config.mjs. The example has the packages
# the config needs, so setup's end names none. The last screen shows what was written. grep keeps the dry run's
# other diffs off the screen, and npx --yes keeps npx's own question before a first download out of that pipe. The
# frame is taller than the shared one, so that setup's plan and its end fit it.
# test/lint-configs-tape.test.ts plays these lines in-process and holds each screen to its frame; typing at 20 ms keeps
# the GIF within its 20 s.
# fixture: ts-app
Set Height 860
Set TypingSpeed 20ms
Type "npx --yes {{brand.npmName}} setup --dry-run --verbose | grep -A 16 'sets up ESLint'"
Sleep 400ms
Enter
Wait+Screen /To take these settings over/
Sleep 4s
Type "clear && rm eslint.config.js && npx {{brand.npmName}} setup --yes"
Sleep 400ms
Enter
Wait+Screen /Extras for later/
Sleep 4s
Type "clear && head -20 eslint.config.mjs"
Sleep 400ms
Enter
Sleep 4s
