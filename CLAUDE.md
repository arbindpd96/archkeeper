@AGENTS.md

## Claude Code specifics

- **Hooks** come from the kit (`.claude/hooks/archkeeper/`, options in `.archkeeper/config.json`). If a hook blocks you, fix the cause; never work around it.
  - Block dangerous commands, secrets and AI attribution.
  - Format and lint every edited code file, and check its comments.
  - On stop, run `check:quick` when code has changed, and ask for a feature-memory update.
- **Session start** injects the active feature's "Next step". When several features are in progress it only names them: ask which one we are on, then run `/new-feature <name>` to resume it.
- **Skills**:
  - `/new-feature`: start a feature with its memory file.
  - `/handoff`: save progress before ending.
  - `/update-map`: refresh `docs/architecture.md`.
  - `/adr`: record a decision.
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

- AGENTS.md holds the rules every AI tool shares: change shared rules there.
- Keep personal notes in CLAUDE.local.md, which git ignores.
- Restart Claude Code after changing these instructions; permission and hook edits apply while it runs.

<!-- archkeeper:end claude-code -->
