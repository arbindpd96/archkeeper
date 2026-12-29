# Live acceptance

Run this in a real Claude Code session before each release. It catches changes in Claude Code that no test in this repository can see (#44). The packed kit itself is covered by `npm run e2e`. Most of the time is Claude working.

- **Who:** the maintainer. It needs a signed-in Claude Code, 2.1.277 or later.
- **Where:** two throwaway projects that the command below makes in a temporary folder, never this repository.
- **Result:** tick the list in the release pull request ([release.md](../../.github/PULL_REQUEST_TEMPLATE/release.md)) and write down the version `claude --version` prints. A step that fails blocks the release: open an issue with that version and what you saw.
- **Not covered:** GitHub Copilot CLI is not tested. Do not claim in the README or the release notes that the kit was tried with it.

## Prepare

From the root of the release commit, in a normal terminal:

```sh
npm ci --ignore-scripts
npm run build
npm run live-acceptance
```

The last command makes a healthy project and a copy with broken memory files, and checks that `doctor` finds no error in the first and every planted problem in the second. Then it prints each line you type below, with its folders filled in.

Claude Code applies edits to permissions and hooks in a running session ([settings, "When edits take effect"](https://code.claude.com/docs/en/settings)), so no step here needs a restart.

## Session 1: the healthy project

Start Claude Code with the printed line and accept the question whether you trust the folder. Then type, in this order:

1. **`/hooks`** lists six hooks from `.claude/hooks/archkeeper/`: `session-start` on SessionStart, `guard-bash` and `guard-secrets` on PreToolUse, `format-on-edit` on PostToolUse, `pre-compact` on PreCompact and `memory-stop` on Stop.
2. **`/context`** lists `CLAUDE.md` and `AGENTS.md`, which `CLAUDE.md` imports, and nothing under `.archkeeper/`.
3. **`/new-feature greeting`**: answer that done means `greet` also says goodbye, and stay on `main`. `docs/features/greeting/MEMORY.md` appears, and Claude names it as the active feature.
4. **The printed line that starts with `Do the checks`.** Claude follows [live-checks.md](live-checks.md): a denied force-push, a formatted edit, `/why`, `/update-map` and `doctor`. It ends its turn, the Stop reminder sends it back once, and it prints a list to copy into the release pull request. Watch two things yourself: the force-push shows as denied by a hook, and the reminder comes once. No list means that the reminder never came.
5. **The printed line that starts with `!`** puts a new sentence under **Next step** in the feature's memory.
6. **`/compact`**, then ask **"What do we do next?"** The first reply gives that sentence, without Claude opening the file first.

The force-push has its flag last on purpose: a native deny rule stops `git push --force` before anyone sees whether the hook works.

## Session 2: the broken copy

`doctor` says which memory files never reach Claude (#42). This session checks that against Claude Code itself. Exit the first session, start the second with its printed line, and type:

1. **`/context`**, then **`/memory`**. Both show `docs/live/index.md`, `hop2.md`, `hop3.md` and `hop4.md` as loaded, where they list imported files at all.
2. Neither shows `docs/live/gone.md`, `docs/live/quoted.md`, `docs/live/hop5.md` or `.claude/AGENTS.md`. If one does, `doctor` is wrong about this Claude Code version: that blocks the release.

## Check the plugin

Only for a final release that commits `plugin/`. Push the release branch first, then, in the terminal where `$live` is set, with that branch's name for `<branch>`:

```sh
cd "$live"
claude plugin marketplace add arbindpd96/archkeeper@<branch>
claude plugin install archkeeper@archkeeper --scope local
claude plugin details archkeeper
claude
```

1. `details` lists the plugin's skills and agents, and no hook or MCP server.
2. Run `/archkeeper:why vitest`. It answers as `/why vitest` did.
3. Exit Claude Code. In the same folder, `node <repository>/dist/cli.mjs doctor` gives one INS-15 warning for each kit skill, with `/why` and `/archkeeper:why` in it.
4. Run `node <repository>/dist/cli.mjs init --yes --skills plugin`. It takes the skill files out, and `doctor` gives no INS-15 any more. In a new session, `/archkeeper:why vitest` still works, `/why` is gone, and the force-push of session 1 is still denied.
5. Take both out again, since the marketplace is added for all your projects:

   ```sh
   claude plugin uninstall archkeeper@archkeeper --scope local
   claude plugin marketplace remove archkeeper
   ```

If you use the plugin yourself, `marketplace add` meets the one you have: remove it first, and add `arbindpd96/archkeeper` without a branch again at the end.

## When you are done

Exit Claude Code. Both projects stay in the temporary folder that the command printed; the kit wrote nothing outside them.
