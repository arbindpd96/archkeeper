@AGENTS.md

## Claude Code specifics

- **Hooks** come from the kit (`.claude/hooks/archkeeper/`, options in `.archkeeper/config.json`). If a hook blocks you, fix the cause; never work around it.
  - Block dangerous commands, secrets and AI attribution.
  - Format and lint every edited code file, and check its comments.
  - On stop, run `check:quick` when code has changed, and ask for a feature-memory update.
- **Session start** injects the active feature's "Next step". When several features are in progress it only names them: take the one that fits the first message and say so, or ask once. `/start <name>` resumes one.
- **Skills**:
  - `/start`: start a feature with its memory file.
  - `/save`: save progress before ending.
  - `/map`: refresh `docs/architecture.md`.
  - `/decide`: record a decision.
  - `/why <topic>`: search past decisions.
  - `/demo-gif`: record a README GIF for a shipped feature.
- **Agents**:
  - Run `reviewer` on the diff before opening a PR.
  - Run `security-reviewer` on anything that touches hooks, permissions, or files written into users' projects.
- **Planning**: for changes that span three or more files, plan first (plan mode) and confirm the plan with the maintainer.
- **Rules**: path-scoped rules live in `.claude/rules/` and load automatically for matching files.
- **Reference**: `docs/research/claude-code-reference.md` holds verified Claude Code facts. Re-check live docs before relying on anything marked unverified.

<!-- archkeeper:begin claude-code -->

## Claude Code

- Change rules that every AI tool shares in AGENTS.md.
- For a change that touches several files, propose plan mode before editing.
- After a wrong turn, name `/rewind` to the user instead of patching on; it misses files only shell commands changed.
- When the user turns to an unrelated task in a long session, say once that `/clear` starts it cheaper.

<!-- archkeeper:end claude-code -->

<!-- archkeeper:begin code-list -->

- To find a function, class or type by name, search `.archkeeper/local/code-index.txt` first, such as `^slugify `: it gives file, line and arguments. It can be missing or lag behind, so when a name is not there, search the code too.

<!-- archkeeper:end code-list -->
