# ADR-0015: Hook runtime and per-hook failure policy

- Status: accepted; that earlier names (`legacySlugs`) are accepted is superseded by [ADR-0025](0025-the-name-is-final.md)
- Date: 2026-10-09
- Deciders: arbindpd96 (owner)
- Supersedes: none

## Context

Generated hooks run on every matching tool call, on macOS, Linux and Windows, in projects we have never seen.

- **Windows.** Exec form needs a real executable. npm `.cmd` and `.bat` shims fail, but `node.exe` works (reference §1.6).
- **Node may be missing.** The native Claude Code binary never invokes Node, so a Python-only teammate may have no `node` on PATH (reference §1.6).
- **Speed.** A Node hook takes about 35 ms locally (reference §7.1).
- **Exit codes.** Exit 0 means success and stdout JSON is read; exit 2 blocks and sends stderr to Claude; any other code, or invalid JSON, is a non-blocking error and the action proceeds (reference §1.5). A hook that crashes therefore fails open unless it catches its own errors.
- **Output limit.** Hook output over 10,000 characters is saved to a file instead of being injected (reference §1.5). SessionStart context is injected every session and counts toward each preset's always-on budget ([ADR-0017](0017-lightness-budgets.md)).
- **Parallel hooks.** Hooks on the same event run in parallel, and when several return `updatedInput` the last one to finish wins (reference §1.7).
- **Prefix-only rules.** Native Bash permission rules match on the command prefix only, so `Bash(git push --force:*)` does not catch `git push origin main -f` (reference §1.9).

This repo's hand-written hooks in `.claude/hooks/` were hardened in the PR #1 security review and again in #65 (PR #70). Those lessons are recorded in `.claude/rules/generated-files.md`:

- guard-secrets fails closed with `ask` (8ba364c).
- Formatters run without a shell and only on files inside the project (a62ff63).
- The stop check runs without a shell or npm lifecycle scripts (808f276).
- Hook state is confined to the project and symlinks are refused (ceb154e).
- `.env` reads are denied at any depth (a57a792).
- guard-bash first matched regexes against the raw command. That proved bypassable and could time out, which failed open, so it now tokenizes the command and judges the parsed commands (72efe48), hardened further in #65. It asks when it cannot load, cannot parse, or the command is longer than 8,000 characters.

R1 built the build side ([ADR-0011](0011-single-package.md)):

- tsdown turns each `src/hooks/<name>.ts` into a self-contained `dist/hooks/<name>.mjs` that may import only `node:` built-ins and may inline no npm package (`deps.onlyImport: []`, `deps.onlyBundle: []`).
- Lint allows hooks to import only `node:` built-ins and `src/hooks/runtime`.
- `budgets.json` caps each hook bundle at 30 kB.

## Decision

### Form

Hooks are TypeScript in `src/hooks`, bundled into zero-dependency `.mjs` files and installed under `BRAND.hookDir` (`.claude/hooks/archkeeper/`, [ADR-0012](0012-brand-constants.md)) as `owned` files ([ADR-0014](0014-on-disk-contract.md)). They are registered in exec form, never shell form:

```json
{
  "type": "command",
  "command": "node",
  "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/archkeeper/<name>.mjs"],
  "timeout": 10
}
```

Placeholders in `args` are substituted as plain strings, so project paths with spaces need no quoting (reference §1.2).

### Runtime contract

`src/hooks/runtime` ports `.claude/hooks/lib.mjs`. Every hook:

- reads stdin JSON defensively: bad input becomes `{}`, missing fields are tolerated, and unverified fields such as the SessionStart `source` are read with a fallback (reference §12)
- answers with exit 0 plus JSON, or exit 2 plus stderr, never both
- never touches the network ([ADR-0018](0018-offline-no-telemetry.md))
- keeps state only under `.archkeeper/local/` (ADR-0014), writing `local/.gitignore` whenever it creates `local/`: every folder on the way must resolve inside the project and must not be a symlink, files are opened without following symlinks (`O_NOFOLLOW`, plus an `lstat` check before the open because Windows lacks that flag) and created with mode `0600`, and a refused write is skipped and reported, never redirected
- reads or injects into context only files whose real path is inside the project and that are not symlinks; guard-secrets alone reads the file a write changes, through its real path wherever that is, only to compare the write with it and never into context; a Node.js tool's package folder may resolve outside the project ([note of 2026-11-15](#notes))
- runs child processes with `execFile` and argument arrays, never through a shell:
  - Node tools through `process.execPath` and the tool's JS entry file
  - npm scripts through npm's own JS entry with `--ignore-scripts`
  - Python tools from `.venv` or PATH, as real executables
  - never `npx`, a network install, or a `.cmd` or `.bat` shim
- reports paths with forward slashes on every OS
- never returns `updatedInput`
- supports `--self-test`, which runs embedded sample payloads; `doctor` and the e2e use it

### Failure policy, per hook

A crash lets the action proceed (reference §1.5), so each hook declares what it does when it cannot do its job:

| Hook                       | Event                                             | When it cannot do its job                                                                                                        |
| -------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| guard-bash                 | PreToolUse `Bash`                                 | Fails closed with `ask`: load errors, crashes, unparseable commands, commands over 8,000 chars                                   |
| guard-secrets              | PreToolUse `Write\|Edit\|MultiEdit\|NotebookEdit` | Fails closed with `ask`: load errors, crashes, project files it cannot read or replay an edit on, text or edited files over 1 MB |
| session-start, pre-compact | SessionStart, PreCompact                          | Fails open: exit 0 with a one-line note on stderr                                                                                |
| memory stop, stop check    | Stop                                              | Fails open: never blocks the stop                                                                                                |
| format-on-edit             | PostToolUse `Edit\|Write\|MultiEdit`              | Fails open; a missing tool is a silent no-op with a one-time hint                                                                |

Both guards fail closed because the backstop behind them is thin: deny rules are prefix-only, and a secret that reaches a commit cannot be taken back.

### Guards

- **guard-bash decides on parsed commands, never on regexes over raw text.** It tokenizes quotes, escapes, here-documents, substitutions and brace expansion within a work budget, unwraps wrappers such as `sudo`, `env`, `xargs` and `bash -c`, and judges each simple command. When a case is ambiguous it asks rather than denies.
  - It asks before any command that names a `.env`, `.env.*` or `.envrc` file at any depth, such as `cat sub/.env.local` or `source .env`, except templates such as `.env.example`. The `Read` deny rules below cover only the Read tool, so this is the only check on shell access to those files.
- **guard-secrets** scans every string a write would put into a file, denies likely secrets with a reason that names the rule and the file but never the value, and asks before editing `.env`, `.env.*` or `.envrc`, except templates such as `.env.example`, judged by both the given path and its real path.
  - An `archkeeper:allow-secret` pragma exempts a line only when that exact line is already in the file on disk. The guard reads the file through one descriptor opened with `O_NOFOLLOW` and `O_NONBLOCK`, after an `lstat` check for platforms that lack those flags, and only when it is a regular file of at most 1 MB. It resolves a relative path against the session's working directory, follows symlinks such as `CLAUDE.md` linked to `AGENTS.md`, and reads the real path wherever it is. It never decides whether a path is inside the project: case-insensitive file systems, firmlinks and hardlinks make a path-prefix check unreliable, and an edit judged as outside would skip the replay.
  - A Write, Edit, MultiEdit or NotebookEdit that adds a pragma line matching a secret rule asks instead, so an agent cannot approve its own secret through those tools. The user confirms each new fixture once, and later edits that keep the line pass. Shell writes such as `printf … >> src/a.ts` never reach guard-secrets, and guard-bash does not scan them for secrets; that is out of scope for v0.1.
  - An Edit or MultiEdit on a project file is judged by the lines it leaves in the file, not by its `new_string` alone, because an edit to part of a line, such as only the token on a marked line, never shows that line. The guard replays each `old_string` → `new_string` (honouring `replace_all`) on the file and asks about every new line that holds a likely secret. It also asks, naming the cause, when the file is not a regular file or is over 1 MB, when an `old_string` is not in it, or when `replace_all` is present but not a boolean.
  - An edit outside the project, such as to Claude Code's auto memory under `~/.claude/projects/` (reference §2.4), is replayed the same way, so it prompts only for a new secret line.
  - Any write whose target path cannot be resolved, such as a dangling symlink to a `.env.local` that does not exist yet, asks, because neither its real name nor its contents can be checked.
  - Known limits: a hardlink to a `.env` file passes the name check, because a file's other names cannot be found from one of them; and on Linux a path through `/proc/self/` resolves against the hook's process, not the tool's. Making such a hardlink through the shell already asks in guard-bash, which flags `.env` arguments.
  - For NotebookEdit the guard compares marked lines with the raw `.ipynb` JSON, so a marked line in a notebook cell asks on every edit.
  - Every secret pattern runs in linear time: patterns that need text after an unbounded run start at a lookbehind, so each run of token characters is tried once. The guard asks rather than scan written text, or an edited file, over 1 MB, or replay edits that would scan more than 50 million characters, counted as each edit grows the text, so a check stays far below the 10-second hook timeout. A timing test holds this.
  - This repo's guard-secrets already follows every rule above, except that its reasons name the rule but not the file.
  - The pragma is also accepted under every `BRAND.legacySlugs` prefix (ADR-0012).
- **Repo-specific policies** such as `blockAiAttribution` and `blockNoVerify` are module options, off by default.

### Deny rules

The safety module is in every preset. Besides registering the guards, it writes these `permissions.deny` rules, each owned by its list and exact string (ADR-0014):

- `Read(**/.env)`, `Read(**/.env.*)`, `Read(**/.envrc)`
- `Bash(rm -rf:*)`
- `Bash(git push --force:*)`, `Bash(git push -f:*)`

The rules are defence in depth: they still apply when a hook cannot run.

- They match on prefix only, so the guards are the fine-grained layer for everything the rules let through.
- `Bash(rm -rf:*)` is coarser than guard-bash: it denies every command that starts with `rm -rf`, safe ones such as `rm -rf dist` included, whatever guard-bash decides. The guard runs first, but its verdict never bypasses a deny rule (reference §1.7; see [Consequences](#consequences)).
- `Read(**/.env.*)` also blocks reading `.env.example` with the Read tool, while guard-bash lets the shell read it.

The AGENTS.md block and the README must say all three.

### Injected context and feedback

- SessionStart `additionalContext` is capped at 1,200 / 3,000 / 4,000 characters for small / medium / full, far below the 10,000-character limit.
- At the cap it keeps content in a fixed priority order: Next step, Goal, the last 5 Decisions, the compact snapshot (at most 20 lines), then the architecture Overview (medium and full).
- Per-event feedback, such as lint errors and stop-check failures, is capped at 40 lines.

### Generated settings

Generated settings always carry the SchemaStore `$schema` (set only when absent). They never contain `once`, `if` on a non-tool event, `permissions.defaultMode`, `autoMode`, a model id or `enabledMcpServers` (reference §1.2, §1.9, §11, §12). A static test checks every preset × stack output.

### Generated skill and agent frontmatter

Frontmatter can widen access without touching `settings.json` (reference §3.1, §3.2):

- `hooks` registers hooks outside `settings.json`; a skill's stay registered for the rest of the session.
- A skill's `allowed-tools` lets Claude use those tools without a prompt.
- An agent's `permissionMode` can be `acceptEdits`, `auto`, `dontAsk` or `bypassPermissions`.
- `mcpServers` adds MCP servers.
- A skill's `` !`cmd` `` runs a command at load time, without a prompt, whenever the permission rules or the skill's own `allowed-tools` allow it.

So every skill and agent the kit generates, for the project or for the plugin ([ADR-0016](0016-delivery-split.md)), follows an allowlist of keys and values. A key that is not on the list fails the static test, so a key Claude Code adds later is refused until it has been reviewed:

- skill keys: `name`, `description`, `argument-hint` (added by the [note of 2026-10-19](#notes)), `disable-model-invocation`, `user-invocable`, `allowed-tools`, `arguments` and `paths`
- agent keys: `name`, `description`, `tools`, `disallowedTools`, `model`, `permissionMode`, `maxTurns`, `memory` and `skills`
- never `hooks` or `mcpServers`
- `permissionMode` only as `default` or `plan`
- `model` only as an alias (`inherit`, `sonnet`, `opus` or `haiku`), never a model id
- `memory` only as `project` or `local`, never `user`, which keeps the agent's memory under the user's home directory, outside the project, and carries it into every project
- a skill's `allowed-tools` lists only `Read`, `Grep`, `Glob` and `Bash(<command>)` entries, because every tool it lists runs without a prompt:
  - A `Bash` entry is an exact literal command with no wildcard, such as `Bash(git status)`, so `Bash(*)`, `Bash(git:*)`, `Bash(git log:*)` and `Bash(npm *)` are refused. A wildcard after a subcommand still admits its flags, and flags can write files or run programs: `git log --output=<path>` writes any content to any path, and `git grep -O<cmd>` runs `<cmd>`.
  - An entry never contains a flag that writes a file or runs a program: `--output`, `-O` or `--open-files-in-pager`, `--ext-diff`, `--textconv`, `--exec`, `--upload-pack` or `rg --pre`.
  - Its command is never a shell, wrapper, interpreter or package runner, because each of those runs whatever follows it: `bash`, `sh`, `zsh`, `pwsh`, `cmd`, `env`, `xargs`, `sudo`, `node`, `python`, `deno`, `bun`, `ruby`, `perl`, `npx`, `npm exec`, `pnpm dlx`, `uvx` and the like.
  - No `Edit`, `Write`, `WebFetch`, `WebSearch` or `mcp__` entries, and no other tool. A skill can still use them, with the usual prompt.
  - The static test holds the exact lists.
- an agent's `tools` is always explicit (reference §11); it may list `Bash`, because that list only makes a tool available, and every call still goes through the permission rules and guard-bash
- no `` !`cmd` `` in a skill body; the skill tells Claude which command to run, so the guards judge it

The preset × stack static test checks the frontmatter of every generated skill and agent, and the same test runs on the built `plugin/`.

### Stop hooks

- Stop hooks return at once when `stop_hook_active` is set.
- They block at most once per change set, identified by a fingerprint of the working tree.
- The memory nudge needs an active feature.
- The stop check runs project scripts, so it ships only in the full preset, and even there it is off by default: the hook runs nothing until `checks.stop` is set. Interactive `init` proposes the detected test command and sets it only when the user confirms; scripted `init` sets it only when asked explicitly.
- `checks.stop` is an argument array, never a command line, and its first element must name a runner the hook knows (#38): an npm script, run through npm's JS entry with `--ignore-scripts`; a JS bin from `node_modules/.bin`, run through `process.execPath`; or a Python tool from `.venv` or PATH, run as a real executable. Anything else is skipped with a hint, and nothing runs through a shell.
- The stop check is written into the project and never into the plugin ([ADR-0016](0016-delivery-split.md)).

### Budgets

These are part of the ADR-0017 contract:

- Each bundle is 30 kB or less. This is enforced from `budgets.json` since R1. guard-bash has a limit of its own, 125,000 bytes since 2027-01-02 ([ADR-0017's notes](0017-lightness-budgets.md#notes)).
- p95 latency is 200 ms or less per hook on ubuntu CI, with formatter time excluded. Windows is reported, not gated. This budget joins `budgets.json` with the hook runtime (v0.1 M4).

## Consequences

- Hooks need `node` on PATH, within the `engines.node` range (ADR-0011).
  - Without it, every hook fails without blocking, guards included; only the deny rules still apply.
  - The README's Requirements section must state this (a v0.1 exit criterion, delivered in M9), and `doctor` checks it.
- Kit hooks merge with user hooks by event and `args` path (ADR-0014). User hooks on the same events keep running, because hook arrays are additive (reference §1.8).
- The guards cost extra prompts:
  - guard-bash asks on commands it cannot read.
  - guard-secrets asks once for each new fixture line, on every edit to a notebook cell that holds a marked line, and on every edit to a project file that is not a regular file, is over 1 MB, or has no match for an `old_string`.
  - Edits outside the project, such as to auto memory, prompt only for a new secret line, like any other edit.
  - False-positive suites and asking rather than denying keep the prompts rare.
- Claude cannot run any command that starts with `rm -rf`, because the native rule denies it whatever guard-bash decides. The user runs it, and other spellings such as `rm -r dist` go to guard-bash. #31's rule that safe look-alikes pass applies to guard-bash alone. A user who wants Claude to run `rm -rf` deletes the rule and lists it in the safety module's `optOut` option, and `update` does not add it back (ADR-0014). Without the `optOut` entry, `doctor` and every `update` warn that the rule is missing. The one exception is a copy of the rule the user had before `init`: that copy stays the user's, so after the user deletes it the next `update` adds the kit's own entry once, as ADR-0014's first-contact rule says.
- Repo-specific policies are off by default; this repo turns them on.
- SessionStart output counts toward each preset's always-on budget at its cap (ADR-0017).
- The hooks in this repo's `.claude/hooks/` stay the reference implementation until v0.1 M8 replaces them with generated ones (#45).

## Alternatives considered

- **Bash hooks with jq.** Not Windows-safe.
- **Python hooks.** Slower, and interpreters vary.
- **Compiled binaries.** About 62 MB per platform.
- **Shell-form hooks.** Paths with spaces need quoting, and Windows runs them through Git Bash or PowerShell, whichever is present (reference §1.6).
- **Fail open everywhere.** Regresses the guard-secrets hardening.
- **guard-bash failing open with a stderr note** (the earlier draft, and #31), relying on the deny rules. Prefix-only rules miss reordered flags, chains and wrappers, so a guard that cannot read a command would silently allow it.
- **Regex guards over the raw command text.** Bypassable through quoting, wrappers and chains, and slow inputs time out, which fails open (72efe48).
- **Root-only `Read(./.env)` rules.** Miss nested `.env` files.
- **Exact native rules such as `Bash(rm -rf /)` instead of `Bash(rm -rf:*)`.** They miss every variant, so they would protect nothing once a hook cannot run.
- **One global SessionStart cap of 9,000–10,000 characters.** On its own, it would exceed the small preset's whole budget.

## Notes

- **2026-10-19, v0.1 M5: `argument-hint` joins the skill keys.** Owner approved 2026-10-19 ([v0.1-m5-memory memory](../features/v0.1-m5-memory/MEMORY.md)).
  - Claude Code's skills reference describes it as a "Hint shown during autocomplete to indicate expected arguments", such as `[issue-number]` ([src](https://code.claude.com/docs/en/skills), checked 2026-10-19).
  - It only shows text while the user types a command: it grants no tool and runs nothing. The skill listing Claude gets holds names and descriptions ([src](https://code.claude.com/docs/en/context-window)), so the always-on context does not change.
  - The kit's `/new-feature`, `/why` and `/adr` hint `<name>`, `<topic>` and `<title>`; `/handoff` takes no argument. The static test accepts only such a hint: one name of at most 24 lowercase letters and dashes in angle brackets.
  - Like `disable-model-invocation`, it is a Claude Code key outside the Agent Skills spec, so claude.ai uploads and the Skills API refuse a skill that has it ([src](https://code.claude.com/docs/en/skills#using-skill-frontmatter-outside-claude-code), checked 2026-10-19). Claude Code accepts it in project and plugin skills, the only places the kit's skills go (ADR-0016).
- **2026-11-15, v0.1 M6: a Node.js tool's package folder may resolve outside the project.** Pending the owner's sign-off ([v0.1-m6-map memory](../features/v0.1-m6-map/MEMORY.md)).
  - format-on-edit and the stop check find a Node.js tool at `node_modules/<package>` and follow that folder to its real path, which pnpm's global virtual store, `npm link`, `yarn link`, `pnpm link` and `file:` dependencies put outside the project. That is an exception to the runtime contract's "only files whose real path is inside the project".
  - Only the package's `package.json` is read there, through one descriptor that follows no final symlink, and the `bin` it names runs only when its real path stays inside the package's real folder; no file there is read into Claude's context, only what the tool prints, quoted as data.
  - The link is made by the user's package manager, or committed by the repository, which init warns about when git tracks files in `node_modules` (#37). M6's security review of 2026-11-15 judged the exception acceptable.
- **2026-12-28, v0.2 M4: proof-stop joins the hooks, failing open.** Signed off by the owner on 2026-12-30 ([v0.2-proof memory](../features/v0.2-proof/MEMORY.md)).
  - It runs on Stop, asks once per change set for the proof report and never blocks when it cannot do its job, like the memory stop. While `stop_hook_active` is set it never blocks either, but reads git to record a report given in that round.
  - Its policy is passed to `launch` from `src/hooks/runtime/proof/policy.ts` instead of `FAILURE_POLICY`, which every bundle holds and format-on-edit's budget has no room to grow (ADR-0017).
- **2026-12-29, v0.2 M4: the stop check becomes the full test guard.** Signed off by the owner on 2026-12-30 ([v0.2-test-guard memory](../features/v0.2-test-guard/MEMORY.md)). It changes two rules under "Stop hooks" for this hook alone, and adds two. It replaces "Stop hooks return at once when `stop_hook_active` is set" for the stop check only.
  - While `stop_hook_active` is set it still runs, instead of returning at once, so a fix that does not work is caught. It blocks at most 3 times in a turn, counted for each session, under the 8 blocks in a row after which Claude Code overrides a hook ([src](https://code.claude.com/docs/en/hooks), checked 2026-12-29). A change set that already failed is never run or blocked again. Then Claude may stop, and the user is told that the task is not done.
  - It runs a command only once the user agreed to it in `init` or `update`. The agreement is a hash of the command and, for npm, of every script in the project's own `package.json` and the `.npmrc` there and in each folder above up to the home folder, since npm takes a workspace root's, bound to the folder's real path and the inode of its local state folder, so it does not travel with a commit or an archive. No hook writes it. It does not cover the code the command runs: tests and their configs, scripts of workspace packages, installed tools, the environment such as `NODE_OPTIONS`, or the hook and its registration. A commit that changes one of these runs with no new yes.
  - The command runs under a supervisor, the hook's own bundle started with `--supervise`, which kills the run's process tree at the time limit, after the run ends and when the hook itself is killed.
  - Its bundle loads its logic at once instead of behind a dynamic import, to fit ADR-0017's budget. A bundle that fails to load exits 1, which does not block a stop.
- **2026-12-30: no agent of the kit keeps notes of its own.** Decided with [ADR-0021](0021-agent-memory.md), which the owner accepted that day. So `memory` is no longer an allowed agent key, with any value. This replaces the two lines above that allow it as `project` or `local`.
- **2026-12-30: in the `strict` preset both guards are registered with `onFailure: "block"`** ([ADR-0023](0023-permission-presets-and-guard-prompts.md), 4.0; approved by the owner; its build step B1 is built, and its test T8 passed on 2027-01-01, on macOS). There a guard that cannot start, times out or prints invalid output refuses the call. In `normal` and `relaxed` the failure table stays as it is: the call goes through and the deny rules hold. `strict` needs Claude Code 2.1.295; the kit's minimum stays 2.1.277, and T8's result goes into the reference file.
- **2026-12-30: guard-bash knows the check commands a person confirmed** and asks where [ADR-0023](0023-permission-presets-and-guard-prompts.md)'s limits 7 and 8 fail.
- **2026-12-30: each hook's entry passes its failure policy to `launch`.** The `FAILURE_POLICY` table and `proof/policy.ts` are gone. The policies are the same.
- **2026-12-30, v0.3 M4: design-values joins the hooks, failing open.** PostToolUse `Edit|Write|MultiEdit`, only with the design-system module ([ADR-0022](0022-design-tokens.md)). It is advice only, so an edit stands when the hook cannot tell.
- **2026-12-29, v0.2 M2: SessionStart may say that a file is stale.** Proposed, pending the owner's sign-off ([v0.2-stale-alerts memory](../features/v0.2-stale-alerts/MEMORY.md)). SessionStart shows at most one stale line, before the Next step and inside the same cap; the option `staleAlerts: false` turns it off.
- **2027-01-01: pre-compact also runs on PostCompact, and a module may register that event.** A clarification by the maintainer's agents: it prints plain text for the summary before a compaction, counts afterwards whether the next step survived, and fails open on both events.
- **2027-01-02: a module may register PostToolUseFailure.** A clarification by the maintainer's agents, reported to the maintainer. Claude Code sends it when a tool call fails, and it takes a matcher and an `if` like the other tool events. The `turn` module registers it, since a check that failed sends no PostToolUse. The module format and the lock's keys gain the name, and neither version changes.
- **2027-01-02: a hook after a tool call may run in the background.** A clarification by the maintainer's agents, reported to the maintainer. The module format gains `async: true`, for PostToolUse alone: everywhere else Claude Code has to wait for the answer. The `turn` module sets it on the note after a command that passed, which says nothing to anybody. After a command that failed it stays as it was, since there it may tell Claude to stop trying. Claude Code sets no time limit for such a hook, so the note's own limits hold. While a note is being written it leaves a mark in `local/noting/`, and the stop waits for that, at most 3.5 seconds.
- **2026-12-31: guard-secrets also limits the replay of edits by time.** It asks, with the same reason, once a replay has taken 3 seconds. Why: the limit of 50 million characters under "Guards" does not keep every computer far below the 10-second timeout. Both limits hold.
- **2027-01-02: guard-secrets no longer asks when an `old_string` is not in the file.** A clarification by the maintainer's agents: Claude Code [refuses such an edit itself](https://code.claude.com/docs/en/tools-reference#edit-tool-behavior), so the question was for nothing, and it came often, since format-on-edit changes a file right after an edit. This replaces that one cause under "Guards" and "Consequences". A secret in the `new_string` is denied as before.
  - The documentation says that an `old_string` must match exactly. Claude Code's changelog names two exceptions: curly quotes (2.1.47) and a character written as its `\uXXXX` escape (2.1.277, 2.1.334). So the guard looks a second time with both taken as equal, and judges the lines such an edit leaves.
  - In a MultiEdit an edit without a place is skipped and the others are judged.
