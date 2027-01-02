# repo
# The project's own commands: setup in a Rust workspace writes cargo's build, test, lint and format commands into
# AGENTS.md, and a first map whose folders have the purpose their own Cargo.toml states. Nothing of the project runs.
# test/told-tapes.test.ts plays these lines in-process and holds each screen to its frame and each Wait+Screen to one
# line its command prints.
# fixture: rust-app
Set TypingSpeed 30ms
Type "grep description */Cargo.toml"
Enter
Sleep 2s
Type "npx {{brand.npmName}} setup --yes > /dev/null && grep -A 7 '## Commands' AGENTS.md"
Sleep 300ms
Enter
Wait+Screen /Run the tests/
Sleep 3500ms
Type "grep -A 6 '## Layout' docs/architecture.md"
Sleep 300ms
Enter
Wait+Screen /`mail\/`/
Sleep 5s
