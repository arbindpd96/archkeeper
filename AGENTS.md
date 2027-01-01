# AGENTS.md: archkeeper

Instructions for AI coding agents (Claude Code, Codex, Cursor, Gemini CLI, Copilot) working in this repository.

## Project

archkeeper is an npx CLI plus a Claude Code plugin. It scaffolds a modular, merge-safe Claude Code setup into any project.
Status: v0.1, v0.2 and v0.3 released. Plan: `docs/ROADMAP.md`. Decisions: `docs/decisions.md`.

## Working here

- "Done" usually means that `npm run check` passes.
- After adding a package, module or shared util, update `docs/architecture.md` in the same commit, its hand-kept Index tables included; `/update-map` does not know them.
- Promote a project-wide decision from a feature's memory to an ADR, and commit it alone: `docs(adr): record ADR-NNNN <short title>`.
- This repo runs on its own kit. The kit writes the marked blocks in this file, `CLAUDE.md`, `.gitignore` and `.gitattributes`, `.claude/hooks/archkeeper/`, `.claude/rules/archkeeper/`, its entries in `.claude/settings.json`, and the skills adr, doctor-fix, handoff, new-feature, resolve, update-map and why. Never edit those by hand: change `modules/`, `src/hooks/` or `src/system/`, run `npm run dogfood` and commit the result with the change. CI fails when they differ.

## Code style (enforced in CI)

- Use strict TypeScript and ESM. Keep functions small with descriptive names; code should read clearly without comments.
- Comments:
  - Give each exported function, class, type or constant a JSDoc whose first line says what it does; three lines at most, sentences of 25 words at most (CONTRIBUTING, "Comments"). Inside code, comment only a non-obvious _why_.
  - No comments that restate the code (reviewers reject them; CI rejects JSDoc that only restates a name), no commented-out code, no trailing inline comments.
  - No TODO without an issue reference (`TODO(#12): ...`).
- Limits: function ≤ 50 lines, cyclomatic complexity ≤ 10, ≤ 4 parameters, nesting depth ≤ 3, file ≤ 300 lines.
- Never swallow errors silently. Throw typed errors with actionable messages.
- No runtime dependencies (ADR-0011): every library is a devDependency that tsdown inlines. `budgets.json` caps sizes (ADR-0017).

The full guide is in `CONTRIBUTING.md`.

## Commands

| Command               | Purpose                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm install`         | Install the toolchain and the git hooks                                                                           |
| `npm run check`       | Everything CI runs: format, lint, types, comments, brand, schemas, demos, tests, build, context, latency, package |
| `npm run check:quick` | Types and tests (fast loop)                                                                                       |
| `npm test`            | Tests only                                                                                                        |
| `npm run dogfood`     | Build the kit and update this repo to it                                                                          |

## Git

- Use Conventional Commits (`feat(core): ...`, `fix(cli): ...`, `docs: ...`). Each commit is one atomic, logical change.
- Branch from `main` (`feat/<short-name>`) and open a PR. `main` is protected and requires green CI.
- The maintainer authors every commit. Never add AI co-author trailers or "generated with" lines.
- Never force-push `main`. Never skip hooks with `--no-verify`.

## Docs that must stay current

- `docs/architecture.md`: what exists and where.
- `docs/decisions.md` and `docs/adr/`: why things are the way they are.
- `README.md`: each shipped user-facing feature is named there, with a short section or a link to its page under `docs/`. One of the two shows its GIF, rendered from `docs/media/tapes/<feature>.tape`.
  - Tapes use `{{brand.*}}` placeholders, never the product name, and always run through `scripts/render-tapes.mjs`, never `vhs` directly.
  - CI renders tapes and uploads the GIFs as artifacts; it never commits. Tapes marked `# live` are recorded by the maintainer. See CONTRIBUTING, "Demo GIFs".
  - Pushing a new workflow file needs `gh auth refresh -h github.com -s workflow`.

<!-- archkeeper:begin agent-rules -->

Rules for AI coding agents, such as Claude Code, Codex, Cursor, Gemini CLI and Copilot, in this repository.

## Principles

1. **Think before coding.** State your assumptions. When a request is ambiguous, offer options or ask.
2. **Simplicity first.** Write the least code that solves the problem. No speculative features or abstractions.
3. **Surgical changes.** Touch only what the task needs. Never refactor unrelated working code.
4. **Goal-driven.** Define what "done" means, such as the tests passing, and verify it yourself before you report.

## Before creating anything new

1. Search the codebase for code that already does the job.
2. Reuse or extend it. Never duplicate it.

## Commands

| Command             | What it does  |
| ------------------- | ------------- |
| `npm run build`     | Build         |
| `npm run test`      | Run the tests |
| `npm run lint`      | Lint          |
| `npm run format`    | Format        |
| `npm run typecheck` | Check types   |

## Project docs

- `README.md`
- `CONTRIBUTING.md`

<!-- archkeeper:end agent-rules -->

<!-- archkeeper:begin architecture-map -->

## Architecture map

`docs/architecture.md` maps what exists and where: the stack, the folders and the entry points.

- Before creating anything new, check the map for code that already does the job.
- After adding or removing a module, package, command or shared util, update the map to match (in Claude Code, `/update-map`).

<!-- archkeeper:end architecture-map -->

<!-- archkeeper:begin feature-memory -->

## Feature memory

Each feature keeps its working memory in `docs/features/<feature>/MEMORY.md`: the goal, decisions, progress and next step, so any session can resume it. The active feature is the one named in `.archkeeper/local/active-feature`, else the only MEMORY.md that says `Status: in progress`.

- When a session starts, and before changing code, read the active feature's MEMORY.md fully. If you do not know which feature is active, ask, and offer to start one from `docs/features/_template/MEMORY.md` (in Claude Code, `/new-feature <name>`).
- After an important decision, append it to **Decisions** with the date and the reason.
- Before ending a session, or when the context grows large, update **Done** and **Next step** (in Claude Code, `/handoff`).
- Never contradict a recorded decision without asking the user first.
- Record approaches that failed in `docs/mistakes.md`, so nobody tries them again.

<!-- archkeeper:end feature-memory -->

<!-- archkeeper:begin knowledge -->

## Decisions

`docs/decisions.md` lists the project's long-term decisions, each recorded as an ADR in `docs/adr/`. `docs/glossary.md` defines the project's terms.

- Before changing an established pattern, look up why it is so in these records (in Claude Code, `/why <topic>`).
- Never contradict an accepted ADR without asking the user first. To change one, record a new ADR that supersedes it from `docs/adr/0000-template.md` (in Claude Code, `/adr <title>`).
- Use the glossary's terms, and add one when a new term starts to matter.

<!-- archkeeper:end knowledge -->

<!-- archkeeper:begin safety -->

## Safety guards

Ask the user before any destructive or irreversible shell command, and before reading or editing a `.env` file. In Claude Code, hooks guard this repository unless its config opts one out: guard-bash denies destructive shell commands and asks before irreversible ones, and guard-secrets denies likely secrets in written files and asks before edits to `.env` files. When a guard blocks a call, change the approach; never work around it.

- Claude Code's deny rules back the guards and still apply when a hook cannot run, such as when Node.js is missing.
- Claude Code's deny rules match on the command prefix only, so the guards are the fine-grained layer. Unless opted out, `Bash(rm -rf:*)` denies every command that starts with `rm -rf`, safe ones such as `rm -rf dist` included: ask the user to run those.
- Unless opted out, Claude Code's `Read(**/.env.*)` rule also blocks reading templates such as `.env.example`.
- Claude Code's guards ask when a loop, variable or `$(…)` picks a program, file, push target, API path or file mode: write it out.
- Put long text, never a script, in a file with the Write tool.
- In a quoted search pattern, group a dot-star at the start or after a slash: `grep -E 'dist/(.*)kB'`.
- Never write a secret into a file git tracks: keep it in an environment variable. A test fixture that needs a token-like value takes `archkeeper:allow-secret` on its line, and the user confirms each new one.

<!-- archkeeper:end safety -->

<!-- archkeeper:begin proof -->

## Prove it works

Before you say a task is done, end your message with:

- **What changed:** the files and the behaviour, in a line or two.
- **What I ran:** each command and what it showed, or "not run" and why.
- **Check it yourself:** one thing the person can do to see it work.

Never say that something works unless you ran it in this session.

<!-- archkeeper:end proof -->

<!-- archkeeper:begin attribution -->

No commit message or pull request text carries an AI co-author trailer or a "Generated with" line, one read from a file included.

<!-- archkeeper:end attribution -->
