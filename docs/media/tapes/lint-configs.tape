# repo
# Linter configs: the project has an eslint.config.js, so a dry run only prints the kit's settings as a diff, with how
# to take them over. The user then removes that file, and setup creates eslint.config.mjs. The example has the packages
# the config needs, so the Next steps name none. The last screen shows what was written. grep keeps the dry run's
# other diffs off the screen. The frame holds 23 rows of 100 columns (docs/mistakes.md, 2026-11-15).
# test/lint-configs-tape.test.ts plays these lines in-process and holds each screen to 22 rows; typing at 20 ms keeps
# the GIF within its 20 s.
# fixture: ts-app
Set TypingSpeed 20ms
Type "{{brand.binName}} setup --dry-run --verbose | grep -A 16 'sets up ESLint'"
Sleep 400ms
Enter
Wait+Screen /To take these settings over/
Sleep 4s
Type "clear && rm eslint.config.js && {{brand.binName}} setup --yes"
Sleep 400ms
Enter
Wait+Screen /start your first feature/
Sleep 4s
Type "clear && head -20 eslint.config.mjs"
Sleep 400ms
Enter
Sleep 4s
