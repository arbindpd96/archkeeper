## Safety guards

Ask the user before any destructive or irreversible shell command, and before reading or editing a `.env` file. In Claude Code, hooks guard this repository unless its config opts one out: guard-bash denies destructive shell commands and asks before irreversible ones, and guard-secrets denies likely secrets in written files and asks before edits to `.env` files. When a guard blocks a call, change the approach; never work around it.

- Only Claude Code's deny rules still apply when a hook cannot run. Unless opted out, `Bash(rm -rf:*)` denies every `rm -rf`, even `rm -rf dist`: ask the user to run those.
- Unless opted out, Claude Code's `Read(**/.env.*)` rule also blocks reading templates such as `.env.example`.
- Guards ask when a loop, variable or `$(…)` picks a program, file, push target, API path or file mode: write it out in that command.
- Put long text, never a script, in a file with the Write tool.
- In a quoted search pattern, group a dot-star at the start or after a slash: `grep -E 'dist/(.*)kB'`.
- Never write a secret into a file git tracks: keep it in an environment variable. A test fixture that needs a token-like value takes `{{brand.markerPrefix}}:allow-secret` on its line, and the user confirms each new one.
