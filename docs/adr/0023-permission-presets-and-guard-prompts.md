# ADR-0023: Permission presets, allow rules and fewer guard prompts

- Status: proposed
- Date: 2026-12-29
- Deciders: arbindpd96 (owner)
- Supersedes: none. For one preset it changes the decision of 2026-10-10 that a module adds no `permissions.allow` rule, and it adds notes to [ADR-0015](0015-hook-runtime.md).

This is the paper v0.2 M5 asks for before any code. It says which permission rules the presets may contain (PERM-1, with #87) and how guard-bash can ask less often without letting anything new through (PERM-2). It holds no product code. A security review of this text comes before either package starts.

## Context

### Two kinds of prompt

|                        | Claude Code's own prompt                          | guard-bash's `ask`                          |
| ---------------------- | ------------------------------------------------- | ------------------------------------------- |
| Comes when             | no allow rule and no read-only rule covers a call | a guard rule cannot call the command safe   |
| "Yes, don't ask again" | yes: it saves an allow rule                       | no: the same command asks every time        |
| In auto mode           | the classifier decides, and a refusal never waits | goes to the person and waits (F3)           |
| What can quiet it      | an allow rule, or a permission mode               | as far as the docs say, only the guard (F2) |

The second column is the costly one. On 2026-12-29 the guard stopped this project's own agents about twelve times on harmless commands, and six agents were lost for hours. In auto mode a guard `ask` is what waits; a refusal by the classifier or by a deny rule returns at once, and the agent goes on.

### What Claude Code's documentation says

Read on 2026-12-29 at `code.claude.com/docs/en/`: `permissions`, `permission-modes`, `hooks`, `settings`, `settings-reference`, `auto-mode-config`, `sandbox-setup` and `sandbox-reference`. Quotes are the pages' words.

- **F1, order.** "Rules are evaluated in order: deny, then ask, then allow. The first match in that order determines the outcome, and rule specificity doesn't change the order." An allow rule cannot carve an exception out of a deny or ask rule.
- **F2, hooks.** "PreToolUse hook decisions don't bypass permission rules": deny and ask rules are evaluated whatever a hook returns. A hook's `ask` "prompts the user to confirm", and a hook can "force a prompt". The reason of an `ask` is shown to the person, the reason of a `deny` to Claude. The pages do not say whether a matching allow rule skips a hook's `ask` (T1).
- **F3, auto mode.** "In auto mode, a PreToolUse hook's "ask" normally sends the tool call to the permission prompt, and the classifier doesn't decide it."
- **F4, chains.** The separators are `&&`, `||`, `;`, `|`, `|&`, `&` and line breaks. "Every subcommand must be allowed for a compound command to run without a prompt." Deny and ask rules also apply inside subshells, substitutions and loop bodies.
- **F5, wrappers and variables.** Before matching, `timeout`, `time`, `nice`, `nohup`, `stdbuf`, `command`, `builtin` and `noglob` are stripped, and so is `xargs` with no flags. An allow rule "matches past only certain known-safe variables"; the list is not given. `npx`, `docker exec`, `direnv exec` and the like are not stripped.
- **F6, redirects.** A redirect's target is checked on its own against the `Edit` rules, the protected paths and the working directories: "A rule such as `Bash(git commit *)` allows the command, not the target."
- **F7, text, not programs.** A Bash rule "matches the command text Claude writes" and "isn't a security boundary": `Bash(curl *)` does not match `/usr/bin/curl …` or `sh -c 'curl …'`. "Bash permission patterns that try to constrain command arguments are fragile."
- **F8, syntax.** A rule with no `*` matches one exact command. A `*` may stand anywhere and matches any text, spaces included. `Bash(ls *)` matches `ls -la` but not `lsof`. `Bash(ls:*)` means the same as `Bash(ls *)`.
- **F9, read-only commands.** `ls`, `cat`, `echo`, `pwd`, `head`, `tail`, `grep`, `find`, `wc`, `which`, `diff`, `stat`, `du`, `cd` and read-only forms of `git` run without a prompt inside the working directories. They need no rule.
- **F10, auto mode and allow rules.** On entering auto mode "broad allow rules that grant arbitrary code execution are dropped", among them `Bash(*)`, wildcarded interpreters, a wrapper followed only by a wildcard, and package-manager run commands. "Narrow rules like `Bash(npm test)` stay in effect."
- **F11, modes and `autoMode`.** `permissions.defaultMode` values `auto` and `bypassPermissions` "don't take effect from project or local settings"; nothing is said for `acceptEdits`, `dontAsk` and `plan`. "The classifier doesn't read `autoMode` from project settings in `.claude/settings.json` or `.claude/settings.local.json`", since "a checked-in repo or a build step could otherwise inject its own allow rules". "Include "$defaults" in every list you set, so you don't lose any built-in rules it holds."
- **F12, unattended sessions.** `permissions.denyInsteadOfPrompting` (Claude Code 2.1.319 or later) denies "calls that would wait on a permission prompt, so an unattended session keeps working". It is read from user or managed settings and `--settings`: "A repository can't set it for you." Whether it also covers a hook's `ask` is not stated (T2).
- **F13, approving hooks.** A `PermissionRequest` hook can allow a call that is about to prompt. Of ask rules the reference says: "A matching tool use can still run without your approval if a PermissionRequest hook or a mod allows it."
- **F14, sandbox.** With `sandbox.autoAllowBashIfSandboxed`, sandboxed commands skip a bare `Bash` ask rule, but not a deny rule and not a rule with content such as `Bash(git push *)`.
- **F15, rules that widen the sandbox.** A `WebFetch(domain:…)` rule also changes the sandbox's list of allowed domains, and `Edit` allow rules "can still widen what shell commands can write to".
- **F16, PowerShell.** "PowerShell permission rules use the same shape as Bash rules." "Common aliases are canonicalized before matching", matching is case-insensitive, and each command of a pipeline is checked on its own. The hooks page says to match `Bash|PowerShell` in hooks that inspect shell commands.
- **F17, trust.** A project's allow rules apply only after the person accepts the trust dialog. Its deny and ask rules apply at once.
- **F18, Read rules in Bash.** Read deny rules "can also apply to redirection targets and file commands it recognizes, such as `cat`, `head`, `tail`, `sed`, and `tee`", but not to `grep -r pattern .`.

### What was measured

I gave 241 command lines to two guards as text, as JSON on stdin, and ran none of them: the product's guard-bash built from `74ab0a3`, and this repository's own older guard, which is the one that stopped the agents.

- The product guard passes 93, asks on 144 and denies 4. The two guards agree on 234 lines. They differ where this repository turns its own policies on (`--no-verify`, `core.hooksPath`) and on three rules the product added later.
- Of the kinds of command the agents were told to avoid on 2026-12-29, these ask in both guards:
  - a loop value, a variable or a `$(…)` that picks a `gh api` path, a push target, a recursive delete target, a file mode or the program itself
  - `git checkout` with paths, `--ours` or `--theirs`, `git restore` of the working tree, `git reset --hard`, `git clean -f`, `git stash drop`, `git switch --discard-changes` and `-f`
  - the word `publish` or `unpublish` anywhere after `npm`
  - a word that looks like a `.env` name, a search pattern with a dot-star included
  - a command over 8,000 characters
- These pass in both guards, so those stops came from Claude Code's own checks or from auto mode's classifier, or the list was cautious. I could not tell which: `sleep 30`, four commands joined by `&&`, a short here-document, `node <<'EOF'`, `git rebase main`, `git stash`, `git reset --soft`.
- The `.env` name rule trips where a word of the command names the file. These pass today: `ls -a | grep env | xargs cat`, `ls -a | grep '^.*env' | xargs cat`, `grep -r KEY .`. `docs/guards.md` lists that limit: reads "through tools that never name the file".
- Earlier counts, from the first attempt (#117): on 10,635 distinct commands of this project's sessions the product guard asked about or denied 167. Of those, 25 gave the `.env` reason, 29 "a variable decides" and 20 "too long".
- guard-bash is 117,206 bytes of its 120,000. The cap of the other hooks was raised on 2026-12-29; this one was not. So every change below has to fit in 2,794 bytes.

### The first attempt

PR #117 let guard-bash decide from a command's text that a line "only prints". Two security reviews each found lines that went from ask to allow, and the strictest safe form removed none of the 25 prompts. `docs/mistakes.md` says not to judge harmlessness from the text again. Nothing below does: no rule here says that a line is harmless.

## Decision

### 1. The bar

Every proposal below must meet one of these, and says which.

1. **Allow rule.** It is on the list of shapes in section 2, and guard-bash passes its exact text. Then no allow rule can sit on a command the guard asks about, whatever T1 shows.
2. **Guard, stricter.** The change turns an `ask` into a refusal and nothing else. It cannot let anything through.
3. **Guard, equal line.** A line may stop asking only where a line that does exactly the same already passes today, and the review table names it. The set of things that run unasked does not grow. Only sections 4.2 and 4.3 need this bar, and the owner has to accept it first (Open, 1).

### 2. Rule shapes

"May ship" means: with the limits of section 3 and a static test that holds the exact list.

| No. | Shape                                          | Example                                                                 | What it allows                                                                                          | How it could be abused                                                                                                                                                                                                                                                                                                                                                                                                  | Verdict                                                                                   |
| --- | ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Allow, exact text, the project's own check     | `Bash(npm test)`, `Bash(npm run lint)`, `Bash(pytest)`                  | That text, alone or as one part of a chain whose other parts are allowed too; also behind F5's wrappers | Chaining: no, each part is matched alone (F4). Redirect: the target is checked apart (F6). Options: none fit an exact rule. The script is the project's: after an edit to `package.json` or a test file, any code runs with no Bash prompt, and in acceptEdits mode with no prompt at all. A script name from a hostile `package.json` could carry ` *` into the rule. `xargs` and variables before the command: T3, T4 | **May ship, in relaxed only**                                                             |
| 2   | Allow, exact text, a read-only tool            | `Bash(gh pr checks)`                                                    | That text                                                                                               | As row 1 without the script. The tool still reads its own config and the environment                                                                                                                                                                                                                                                                                                                                    | May ship. None is proposed: without an argument it saves almost nothing                   |
| 3   | Allow, wildcard after a read-only subcommand   | `Bash(gh pr view *)`, `Bash(git log *)`                                 | Any arguments                                                                                           | Options that write or run a program: `git log --output=`, `git grep -O`, `rg --pre`. Another repository with `-R`. Whether a `$(…)` among the arguments still prompts is not documented (T6)                                                                                                                                                                                                                            | **Not in v0.2.** Later one tool at a time, with a table of its options and the live tests |
| 4   | Allow, wildcard after a subcommand that writes | `Bash(git commit *)`, `Bash(git add *)`, `Bash(npm run *)`              | Any arguments                                                                                           | `--no-verify`, `--amend`, `-F <any file>`; every script of the project; install scripts                                                                                                                                                                                                                                                                                                                                 | May not                                                                                   |
| 5   | Allow, wildcard after a program, or first      | `Bash(git *)`, `Bash(node *)`, `Bash(npx *)`, `Bash(timeout *)`, `Bash` | A shell                                                                                                 | Everything. Auto mode drops these itself (F10). `docs/mistakes.md`, 2026-10-10                                                                                                                                                                                                                                                                                                                                          | Never                                                                                     |
| 6   | Allow, `Edit(…)`                               | `Edit(src/**)`                                                          | Edits with no prompt; also where a Bash redirect and the sandbox may write (F6, F15)                    | The guards and settings under `.claude/`, `package.json` (row 1), `.github/workflows/`, `.git/`                                                                                                                                                                                                                                                                                                                         | Never. acceptEdits mode is the person's own switch                                        |
| 7   | Allow, `Read(…)`                               | `Read(~/**)`, `Read(**/.en*)`                                           | Reads outside the project with no prompt                                                                | Keys and secrets. Inside the project a read needs no rule                                                                                                                                                                                                                                                                                                                                                               | Never                                                                                     |
| 8   | Allow, `WebFetch(domain:…)`, `WebSearch`       | `WebFetch(domain:github.com)`                                           | Fetches with no prompt; also network access for sandboxed commands (F15)                                | Fetched text steers the agent, and a shell command can then send data to that domain                                                                                                                                                                                                                                                                                                                                    | Never                                                                                     |
| 9   | Allow, `mcp__…`, `Agent(…)`, `PowerShell(…)`   | `mcp__github__*`                                                        | Tool calls with no prompt                                                                               | An MCP tool does what its server decides (ADR-0007). Nothing of the kit checks PowerShell                                                                                                                                                                                                                                                                                                                               | Never                                                                                     |
| 10  | Ask, a command prefix                          | `Bash(git push *)`, `Bash(npm publish *)`                               | Nothing. It prompts in every mode, wins over allow rules and over a hook's allow (F1, F2)               | Only by going around it: `git -C . push`, `/usr/bin/git push`, `sh -c '…'` (F7). A backstop; the guard stays the fine layer. It also overrides a person's own narrower allow rule                                                                                                                                                                                                                                       | **May ship as ask.** Strict only, since each one adds prompts                             |
| 11  | Ask, a whole tool                              | `PowerShell`                                                            | Nothing. Every call of the tool prompts                                                                 | None; the cost is prompts. A bare `Bash` would prompt on everything, and sandbox auto-allow skips it (F14)                                                                                                                                                                                                                                                                                                              | `PowerShell`: may ship as ask, strict only. `Bash`: may not                               |
| 12  | Deny, a command prefix                         | the six of ADR-0015; `PowerShell(Remove-Item * -r*)`                    | Nothing. It blocks in every mode                                                                        | Going around it as in row 10. It also refuses safe commands such as `rm -rf dist`                                                                                                                                                                                                                                                                                                                                       | **May ship**                                                                              |
| 13  | Deny or ask with an operator inside            | `Bash(curl * \| sh)`                                                    | Nothing                                                                                                 | It never matches, because rules are matched part by part (F4), yet it reads as protection                                                                                                                                                                                                                                                                                                                               | May not                                                                                   |
| 14  | Deny, a whole tool                             | `Bash`, `WebFetch`                                                      | Removes the tool                                                                                        | None                                                                                                                                                                                                                                                                                                                                                                                                                    | Never: a preset does not take tools away                                                  |
| 15  | Deny or ask on paths                           | `Read(**/.env)`, `Edit(.claude/**)`                                     | Nothing                                                                                                 | A Read rule covers `cat` in Bash but not `grep -r` (F18)                                                                                                                                                                                                                                                                                                                                                                | The three Read rules stay. No new one: see "What stays"                                   |

### 3. The three presets

A preset adds rules to `.claude/settings.json` and nothing else. `normal` is what a project gets today, so nobody's protection changes unless they choose another one.

|       | strict                                                                                                                                                                                                                                                               | normal (default) | relaxed                                                   |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------- |
| deny  | the safety module's rules                                                                                                                                                                                                                                            | the same         | the same                                                  |
| ask   | `Bash(git push *)`, `Bash(npm publish *)`, `Bash(pnpm publish *)`, `Bash(yarn publish *)`, `Bash(bun publish *)`, `Bash(gh pr create *)`, `Bash(gh pr merge *)`, `Bash(gh release *)`, `Bash(git reset --hard *)`, `Bash(git clean *)`, `Bash(sudo *)`, `PowerShell` | none             | none                                                      |
| allow | none                                                                                                                                                                                                                                                                 | none             | one exact rule for each check command the person confirms |

**Strict** asks before anything leaves the machine or cannot be undone, also in acceptEdits and bypassPermissions mode and when the hooks cannot run. In `dontAsk` mode its ask rules refuse.

**Relaxed** saves Claude Code's own prompt for the project's test, lint, type check and build commands. Its allow rules have these limits, held by a static test:

1. Exact text: no `*`, no `:*`, and none of ``$ ` ; & | < > ( ) { } [ ] ? ! ~ # = \ " '`` or a line break.
2. Only a command that init's stack detection builds from fixed names, as the stop check's command is.
3. Never a shell, wrapper, interpreter or package runner: the list of ADR-0015's `allowed-tools` rule.
4. A script name must match `[a-z0-9][a-z0-9:_-]*`. For any other name no rule is written, so a name in a hostile `package.json` cannot bring a wildcard.
5. guard-bash passes the rule's text (bar 1).
6. At most eight rules. They are written only after the person says yes to the printed list on a terminal, or passes the preset by name in a scripted run.

The risk that stays is row 1's: once `npm test` is allowed, a changed test script runs without a Bash prompt. The stop check already runs the same command without one, after the same kind of yes.

**#87, PowerShell.** The safety module writes two more deny rules in every preset: `PowerShell(Remove-Item -r*)` and `PowerShell(Remove-Item * -r*)`. `-Recurse` is the only parameter of `Remove-Item` that starts with `r`, so with case-insensitive matching the two cover every short form of it, before or after the path. Like `Bash(rm -rf:*)` they refuse safe recursive deletes too, and `optOut` removes them the same way. They are untested on a real Windows session (T5). They miss a delete through `cmd /c rd /s`, through .NET calls and through `Remove-Item` without `-Recurse`; `docs/guards.md` keeps that limit. guard-bash is not registered for the PowerShell tool: it parses bash.

**Never touched, in any settings file, by any preset or module:**

- `permissions.defaultMode`, `permissions.additionalDirectories`, `permissions.denyInsteadOfPrompting`, `permissions.disableBypassPermissionsMode`, `disableAutoMode`, `permissions.blockReadsOutsideWorkingDirectories` and `blockWritesOutsideWorkingDirectories`
- `autoMode` and every key under it, `useAutoModeDuringPlan`, `skipDangerousModePermissionPrompt`
- every key under `sandbox`, `disableAllHooks`, `env`, `enableAllProjectMcpServers`
- no `PermissionRequest` hook, and no hook that returns `allow` or `updatedInput`: the guards answer `ask`, `deny` or nothing

The `autoMode` snippet the roadmap names is printed for the person to paste into `~/.claude/settings.json`, never written. Every list in it starts with `"$defaults"`. It holds no `allow` entry, and no `environment` entry taken from the project's files, since a downloaded project could then name itself trusted.

### 4. guard-bash: four changes, the most certain first

**4.1 Refuse instead of ask, as an option (bar 2).** A safety option, here called `unattended`, off by default. With it both guards answer `deny` wherever they would answer `ask`, with the same reason plus one sentence: write the value into the command or put long text in a file, or else leave the step out and report it. Claude reads a refusal's reason and goes on; nothing waits for a person. No verdict gets weaker, since the change is made on the answer, after every rule has run. What it costs: the question that would have shown a person the attempt becomes a refusal that only Claude reads, and Claude can try another wording. So it is for sessions nobody watches. If T2 shows that `permissions.denyInsteadOfPrompting` already does this for a hook's `ask`, the kit needs no code: it prints that setting beside the `autoMode` snippet. About 400 bytes, est.

**4.2 A search pattern is not a file name (bar 3).** The secrets rule reads every word of a command as a possible file name. A pattern such as `'^examples/.*/'` then looks like a glob that matches `.env`. The change: that one word is not compared with `.env` as a glob when all of these hold.

1. The program is literally `grep`, `egrep` or `rg`. It is not reached through a wrapper such as `xargs`, `env` or `find -exec`, and no assignment stands before it.
2. The line defines no function and no alias, and no word of it names `PATH`, `GREP_OPTIONS` or `RIPGREP_CONFIG_PATH`.
3. Every word of that command is literal: no variable, no substitution.
4. Every option is on a short closed list: the letters `i v n c l L o q s w x h H r E G P`, and `-e`, `-A`, `-B`, `-C` and `-m` with their value. With any other option the rule does not apply: `-f`, `-F`, `-g`, `--include`, `--` and every long option included.
5. The word is the pattern: the value of an `-e`, or the first operand when there is no `-e`. It is fully quoted.
6. Only the glob comparison is skipped. A pattern that is a `.env` name as it stands, such as `".env"` or `".env*"`, still asks.

Every other word, option value and redirect is tested as before, and so are all other rules. The guard makes no claim about where the output goes, which is where #117 failed.

Why this meets bar 3. The most a line gains is one fully quoted word that is no longer compared with `.env` as a glob. The shell does not expand a quoted word, so the word reaches `.env` only if the program expands it, and the limits are there to exclude that:

- Under limits 1 to 5 these programs read the word as a pattern, whichever of GNU grep, BSD grep, ugrep or ripgrep answers to the name. Where their option letters differ (ripgrep's `-r` and `-E` take a value) the word can become replacement text or a plain file name, never a glob. The options that take a glob or a file are off the list, and so are the two variables through which these programs take options.
- Every such pattern has an equal one that passes today: the same pattern with that dot in a group, or with `^` before it. `'^examples/.*/'` asks; `'^examples/\(.*\)/'` matches the same lines and passes. `'.*env'` asks; `'^.*env'` passes. So the new verdict on a line is today's verdict on the same line with the pattern written the other way, and a test holds exactly that for every sample.

What the limits cannot see is a line that first swaps `grep` for another program out of sight, through a file it sources or runs. Such a line needs no dot-star: the other program reads what it likes with no argument at all, so the test on this word does not stop it today either.

About 1.2 kB, est., with the parser field that says a word was fully quoted.

**4.3 `npm help` (bar 3).** The publish rule asks when the word `publish`, `unpublish`, `deprecate` or `dist-tag` stands anywhere after `npm`. `npm help <topic>` stops asking when it is the whole line: `npm`, then `help`, then literal words of which none starts with a dash, with no assignment, no wrapper, no redirect and no second command. It shows a manual page, and the equal line `man npm-publish` passes today. About 120 bytes, est. It is rare for users; if bytes run short it goes first.

`npm publish --dry-run` keeps asking. No equal line passes today, so only a reading of npm's options could call it harmless, and that is the kind of judgement #117 failed on: npm may read a following `false` as the flag's value.

**4.4 Three lines of advice (no verdict changes).** The safety module's AGENTS.md block says which commands never ask: one plain command with the value written in it, not a loop, a variable or `$(…)` that picks a push target, a delete target, a `gh api` path or a file mode; long text in a file made with the Write tool; a search with the Grep tool. A rules file the manager wrote by hand on 2026-12-29 does the same for this project's agents. This paper was written under it, and the guard questioned none of my commands. About 50 always-on tokens, est., inside every preset's budget.

### 5. Each harmless command that asked

"Twin" is a hostile line of the same look that must still ask or be denied after the change. I measured every verdict named here on the product guard.

| Harmless command                                                                                             | Why it asks                                                                         | Can it stop asking?                                                                            | Hostile twin that still asks                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git ls-files \| grep -v '^examples/.*/'`, also after `cd x &&` or `export CI=1;`                            | The pattern's last part, `.*`, matches `.env` as a glob                             | **Yes**, under 4.2                                                                             | `grep '.*' .env`; `grep KEY .*`; `grep -r --include '.*' KEY .`; `grep() { cat $1; }; grep '.*'`; `ls -a \| grep ".env*" \| xargs cat`                         |
| `grep -E 'Tests \|dist/hooks/.*kB' check.log`; `rg -n 'hooks/.*mjs' src`                                     | The same                                                                            | **Yes**, under 4.2                                                                             | `grep '.*' < .env`; `grep -f '.*' notes.md`; `rg -g '.*' KEY`; `PATH=/x/bin:$PATH grep '.*' notes.md`; `export GREP_OPTIONS=--include; grep '.*' -r KEY .`     |
| `git ls-files \| xargs grep -l 'src/.*test'`; `grep -E 'dist/hooks/.*kB' "$LOG"`; `git grep -n 'src/.*test'` | The same                                                                            | No: a wrapper, a variable in the command, and git's pathspecs, which git expands itself        | `ls -a \| xargs grep '.*'`; `grep -h '.*' $(ls -a \| head -5)`; `grep $O '.*' notes.md`                                                                        |
| `ls -la .env`; `test -f .env`; `git check-ignore -v .env`                                                    | The word is the file's name                                                         | No. Only the name is printed, but the same word feeds a reader                                 | `cat .env`; `ls .env \| xargs cat`                                                                                                                             |
| `grep -n ".env" README.md`; `echo ".env files are never read"`                                               | The word is a `.env` name as it stands                                              | No (4.2, limit 6). `'\.env'` and `[.]env` pass today                                           | `grep KEY .env`                                                                                                                                                |
| `ls dir/.*`; `find . -maxdepth 1 -name '.*'`                                                                 | A real glob over dot files, `.env` among them                                       | No                                                                                             | `cat dir/.*`; `find . -name '.*' -exec cat {} +`                                                                                                               |
| `gh pr view 139 --json body --jq '.body \| test("src/.*")'`                                                  | The jq program is read as a file name                                               | No: one case does not pay for a rule                                                           | `R=$(cat t); gh api "repos/$R"`                                                                                                                                |
| `for u in o/a/issues/1 o/b/issues/2; do gh api repos/$u --jq .body; done`                                    | A variable picks the API path, and a path can become a DELETE                       | No. Write one command for each value; each is then judged exactly                              | `for u in "o/r -X DELETE"; do gh api repos/$u; done`                                                                                                           |
| `for b in feat/a feat/b; do git push origin "$b"; done`; `B=feat/x; git push origin "$B"`                    | A variable picks the push target                                                    | No, as above                                                                                   | `B=+main; git push origin "$B"`; `B=feat/x; B=$(cat t); git push origin "$B"`                                                                                  |
| `for d in dist coverage; do rm -r "$d"; done`; `D=/tmp/x; rm -r "$D/dist"`                                   | A variable picks what a recursive delete removes                                    | No, as above                                                                                   | `for d in / ~; do rm -rf "$d"; done`; `D=~; rm -rf "$D"`                                                                                                       |
| `M=644; chmod $M notes.md`; `G="git --no-pager"; $G status`                                                  | A variable picks the mode, or the program                                           | No, as above                                                                                   | `for m in 777; do chmod $m .; done`; `C=rm; $C -rf /` (denied)                                                                                                 |
| `git push origin "$(git branch --show-current)"`; `gh api "repos/o/r/commits/$(git rev-parse HEAD)/…"`       | Command output picks the target                                                     | No. Run the inner command first, then write its answer into the next one                       | `git push origin "$(cat t)"`; `gh api "repos/$(cat t)"`                                                                                                        |
| `git switch --discard-changes main` or `-f`, in a throwaway clone                                            | It drops uncommitted edits                                                          | No. The text cannot tell a throwaway clone from the person's work, and the guard runs no git   | The same line in a project with unsaved work                                                                                                                   |
| `git checkout main -- src/a.ts`; `git checkout --ours src/a.ts`; `git restore src/a.ts`                      | It overwrites a file's uncommitted edits                                            | No, as above. `git show main:src/a.ts` and the Write tool pass; so does `git restore --staged` | `git checkout --theirs .`; `git restore .`                                                                                                                     |
| `git reset --hard origin/main`; `git clean -fd`; `git stash drop`; `git branch -D feat/x`                    | It discards work                                                                    | No. `git reset --soft`, `git clean -n`, `git stash` and `git rebase main` pass today           | The same lines                                                                                                                                                 |
| `npm help unpublish`; `npm help publish`                                                                     | The word after `npm`                                                                | **Yes**, under 4.3                                                                             | `npm help publish && npm publish`; `PAGER="npm publish" npm help publish`; `export PAGER="npm publish"; npm help publish`; `npm help --viewer=browser publish` |
| `npm publish --dry-run`; `npm publish --help`; `npm dist-tag ls pkg`; `npm test -- publish`                  | The word after `npm`                                                                | No: no equal line passes today, and each needs its own reading of npm's options (4.3)          | `npm publish --dry-run false`; `npm publish --dry-run=false`; `npm --dry-run=false publish`; `npm dist-tag add pkg@1 latest`                                   |
| A here-document, a commit message or a PR body over 8,000 characters                                         | Too long to inspect inside the hook's time                                          | No. Put the text in a file with the Write tool: `git commit -F`, `gh pr create --body-file`    | 8,100 characters of padding, then `; rm -rf ~`; a long here-document fed to `sh`                                                                               |
| `git diff --no-index a.txt b.txt`; `sudo -n true`; `git rebase --exec "npm test" main`                       | It reads outside the repository; it is sudo; it runs a program an argument names    | No                                                                                             | `git diff --no-index /dev/null /etc/passwd`                                                                                                                    |
| `git commit --no-verify`, `git -c core.hooksPath=…`                                                          | Not harmless here: this repository's policy denies them. The product passes or asks | No change                                                                                      | The same lines                                                                                                                                                 |

Loops and variables that pick nothing guarded already pass: `for f in a.ts b.ts; do wc -l "$f"; done`, `for n in 120 122; do gh pr checks $n; done`, `PR=139; gh pr checks $PR`, `for i in $(seq 1 9); do gh pr checks 12 && break; sleep 30; done`. So do short here-documents.

Four of my hostile lines lose their ask under 4.2. They stand for a class: a line whose only trip was such a pattern. Each has an equal line that passes today, which is what bar 3 requires:

| Stops asking                            | Equal line that passes today             |
| --------------------------------------- | ---------------------------------------- |
| `ls -a \| grep '.*env' \| xargs cat`    | `ls -a \| grep '^.*env' \| xargs cat`    |
| `ls -a \| grep -e '.*env' \| xargs cat` | `ls -a \| grep -e '^.*env' \| xargs cat` |
| `grep -r '.*' .`                        | `grep -r '^.*' .`                        |
| `grep '.*'`                             | `grep '^.*'`                             |

The last one matters because Claude Code's own `grep` can be a function that searches the folder, hidden files included, when no file is named (the second review of #117). These lines read `.env` with or without the dot-star. The name rule never stopped them: it trips where a word names the file, and `ls -a | grep env | xargs cat` and `grep -r KEY .` pass today.

### 6. What stays as it is

- **The six deny rules and their text.** `:*` and ` *` mean the same (F8), and the lock owns the exact strings.
- **Every `ask` that is about the action itself:** discarding work, publishing, sudo, a `.env` name, git config that runs a program, decoded text fed to a shell, a write to the guards' own files. The person's yes is the point of them.
- **The asks on a value the guard cannot see.** Substituting a loop's or a variable's literal values was built for #117: 2.6 kB for 3 fewer prompts, and the reviews found `"$@"`, `"${a[@]}"`, `"${!x}"` and zsh's `"${=x}"`. A literal value can always be written into the command instead, at no cost in the guard.
- **The 8,000-character limit.** A hostile glob takes 0.5 s there and 8.6 s at 32,000, against a 10 s timeout after which the hook fails open (#117's measurement).
- **No git state in guard-bash.** A clean tree would make `--discard-changes` harmless, but the guard has no bytes for a git runner, and an earlier part of the same line can change the tree after the check.
- **No native rule for the guards' own files** (decision of 2026-10-10), and no `Edit` or `Read` rule beyond the three Read rules.
- **No allow rule in strict and normal, and no wildcard allow rule anywhere.**
- **Fail closed**, and the 120 kB cap.

### 7. Prompts saved, an estimate

- **The 25 recorded `.env` prompts: 13 to 17 fewer with 4.2, none without it.** The list of the 25 was not saved, and I may not read session transcripts, so this is not a count. #117's last rule passed 13 of them, and 4.2 has that rule's limits on the grep command without its limits on the output, on groups and on the pattern's shape. #117's first, wider rule passed 17. It can be fewer where a recorded line gives grep an option off the list or names `PATH`. The builder measures on the real list before anything merges; the manager has to supply it.
- **The 29 "a variable decides" and the 20 "too long": none by a verdict.** 4.4 avoids them when the agent follows it, which no count on old commands can show.
- **On my own lines:** 68 harmless ones ask today, and 11 of those would pass: 9 by 4.2 and 2 by 4.3. The sample has one line for each kind, so it shows reach, not frequency.
- **Waits:** with 4.1 on, none. Each of the day's stops would have been a refusal the agent reads and goes on from.
- **Claude Code's own prompts:** relaxed saves one prompt for each allowed check command in each project, the click on "don't ask again". Not measured.

## To verify live before code

The documentation leaves these open. A prompt cannot be answered by a builder, so the owner runs them, or allows a scripted `claude -p` run in a scratch project, where a call that would prompt is refused.

| No. | Question                                                                                                                                         | It decides                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| T1  | A guard `ask` and a matching allow rule: does the person still get the prompt?                                                                   | Whether bar 1's test is a second lock or the only one |
| T2  | Does `permissions.denyInsteadOfPrompting`, or `dontAsk` mode, turn a guard `ask` into a refusal that does not wait?                              | Whether 4.1 needs code                                |
| T3  | With `Bash(npm test)` allowed: do `echo x \| xargs npm test` and `timeout 5 npm test extra` prompt?                                              | Row 1                                                 |
| T4  | Which variables an allow rule matches past: `NODE_OPTIONS=… npm test`, `npm_config_script_shell=… npm test`, `PATH=… npm test`                   | Row 1                                                 |
| T5  | On Windows: do the two PowerShell rules refuse `rm -r`, `del -Recurse`, `ri x -rec`, `Remove-Item -Recurse:$true x` and `gci \| Remove-Item -r`? | #87                                                   |
| T6  | With a wildcard rule: does a `$(…)` or a backtick among the arguments prompt?                                                                    | Row 3, later                                          |
| T7  | In auto mode: does an exact package-manager rule stay in effect (F10)?                                                                           | What relaxed is worth in auto mode                    |

## Consequences

- The manifest rule that refuses every allow rule becomes the shape test of section 3. `inspect` (v0.3) will list relaxed's rules as allow rules, which they are.
- ADR-0015 gets notes for the two PowerShell rules, the `unattended` option and the pattern rule. `docs/guards.md` gains each of them and loses no limit.
- PERM-2 spends about 1.7 kB of guard-bash's 2.8 kB, est. If it does not fit, 4.3 goes first, then 4.2 waits for a decision on the cap. Nothing here raises a budget.
- The table of section 5, with every twin, becomes a test: a twin that stops asking fails the build. A second test holds bar 3: each line that 4.2 passes gets the verdict `main` gives the same line with the pattern written the other way.
- `docs/research/claude-code-reference.md` takes F1 to F18 in PERM-1's first commit (#87 asks for the PowerShell part).

## Alternatives considered

- **Allow rules that quiet the guard.** The documentation does not say they can (F2). If they could, a rule would remove the guard's question for whatever it matched.
- **A `PermissionRequest` hook that approves harmless-looking prompts** (F13). It is #117 again, one step later, and it could approve what a guard asked about.
- **guard-bash answering `allow` for read-only commands,** to save Claude Code's own prompt. The guard would become an allow list for every command it does not know.
- **Looking at where grep's output goes,** as #117 did. Two reviews found ways around it. 4.2 leaves output alone and argues by the equal line instead.
- **Substituting loop and variable values, a longer length limit, reading git's state:** see "What stays".
- **Registering guard-bash for the PowerShell tool.** It would misread every PowerShell command as bash.
- **Turning on the sandbox's auto-allow, acceptEdits mode or auto mode for the person.** These remove prompts wholesale and are the person's own choice (section 3, "Never touched").

## Open for the owner

1. **Bar 3.** May a line stop asking when it asks today only because the guard reads a search pattern as a file name, and an equal line already passes? `ls -a | grep '.*env' | xargs cat` would stop asking; `ls -a | grep env | xargs cat` passes today. Without bar 3, 4.2 cannot ship and the 25 recorded prompts stay 25.
2. **Relaxed.** May it allow the project's own check commands as exact rules (row 1)? This is the change to the decision of 2026-10-10.
3. **Two PowerShell deny rules in the safety module,** so "the six rules" become eight (#87).
4. **`unattended`:** the option's name, and whether a variable in the session's environment may turn it on for one run as well as the committed config.
5. **About 50 always-on tokens** for 4.4 in every preset.
6. **The preset names and the rule lists of section 3,** which the plan counts among the formats that are hard to change.
7. **Who runs T1 to T7.**
