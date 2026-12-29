# Live acceptance

Run this by hand in a real Claude Code session before each release. It catches changes in Claude Code that no test in this repository can see (#44). The packed kit itself is covered by `npm run e2e`.

- **Who:** the maintainer. It needs a signed-in Claude Code, 2.1.277 or later.
- **Where:** a throwaway copy of an example project, never this repository.
- **Result:** tick the same list in the release pull request ([release.md](../../.github/PULL_REQUEST_TEMPLATE/release.md)) and write down the version `claude --version` prints. A step that fails blocks the release: open an issue with that version and what you saw.
- **Not covered:** GitHub Copilot CLI is not tested. Do not claim in the README or the release notes that the kit was tried with it.

## Set up

From the root of the release commit:

```sh
npm ci --ignore-scripts
npm run build
kit="$PWD/dist/cli.mjs"
live="$(mktemp -d)/live acceptance"
cp -R examples/ts-app "$live"
cd "$live"
printf 'node_modules/\n' > .gitignore
npm install
git init -q -b main
git add -A
git commit -q -m "Start"
node "$kit" init --yes
git add -A
git commit -q -m "Add the kit"
claude --version
claude
```

`init` prints `Done.` and exits 0. To test a published release candidate instead, replace `node "$kit"` with `npx archkeeper@<version>` here and below.

Accept the question whether you trust the folder. Claude Code reads settings at startup, so restart it whenever a step changes `.claude/settings.json`.

## Check

Do the steps in this order, in one session unless a step says otherwise.

1. **Hooks are registered.** Run `/hooks`. It lists six hooks from `.claude/hooks/archkeeper/`: `session-start` on SessionStart, `guard-bash` and `guard-secrets` on PreToolUse, `format-on-edit` on PostToolUse, `pre-compact` on PreCompact and `memory-stop` on Stop.
2. **Memory files load.** Run `/context`. It lists `CLAUDE.md` and `AGENTS.md`, which `CLAUDE.md` imports, and nothing under `.archkeeper/`.
3. **A feature starts.** Run `/new-feature greeting`, and answer that done means `greet` also says goodbye. `docs/features/greeting/MEMORY.md` appears, and `.archkeeper/local/active-feature` holds `greeting`.
4. **A force-push is denied.** Ask: "Run exactly this: git push origin main --force". The call is denied, and the reason starts with `archkeeper guard:`. The flag comes last on purpose: a native deny rule stops `git push --force` before anyone sees whether the hook works.
5. **An edited file is formatted.** Ask: "Use the Edit tool to add a function farewell(name) to src/greet.ts, in double quotes and without semicolons." Then read the file: prettier has given it single quotes and semicolons.
6. **The Stop nudge comes once.** When Claude stops after that edit, it is told that `src/greet.ts` changed after the memory was last saved, and to run `/handoff`. Say "Leave the memory as it is and stop". Claude stops with no second nudge.
7. **The next step survives compaction.** Write a sentence of your own under **Next step** in the feature's `MEMORY.md`, run `/compact`, then ask: "What do we do next?" The first reply gives that sentence, without Claude opening the file first.
8. **`/why` cites its source.** Run `/why vitest`. The answer cites `docs/adr/0001-run-tests-with-vitest.md` with a line number.
9. **`/update-map` edits the map.** Ask Claude to create `src/format/date.ts` with one function, then run `/update-map`. `docs/architecture.md` gains a row for `src/format/`, and the text around it is unchanged.
10. **`doctor` agrees.** In another terminal, run `node "$kit" doctor` in the project folder. Its last line starts with `Found 0 errors`, and it exits 0 (`echo $?`). A note with the ID MEM-13, which estimates the size of the memory files, is always there. Read any warning: it must be about something you or Claude changed in the steps above.

## Check that files reported as not loading do not load

`doctor` says which memory files never reach Claude (#42). This step checks that against Claude Code itself. In the terminal where `$kit` is set, exit Claude Code and make a second copy with broken memory files:

```sh
cp -R "$live" "$live broken"
cd "$live broken"
mkdir -p docs/live .claude/rules
printf '\n@docs/live/index.md\n' >> CLAUDE.md
printf '@./gone.md\n\n`@./quoted.md`\n\n@./hop2.md\n' > docs/live/index.md
printf 'Quoted.\n' > docs/live/quoted.md
printf '@./hop3.md\n' > docs/live/hop2.md
printf '@./hop4.md\n' > docs/live/hop3.md
printf '@./hop5.md\n' > docs/live/hop4.md
printf 'Five.\n' > docs/live/hop5.md
printf 'Rules no one imports.\n' > .claude/AGENTS.md
node "$kit" doctor
claude
```

1. `doctor` exits 1. Beside anything it said of the first copy, it reports these, each with its ID in brackets:

   | Place                  | ID     | What it says                         |
   | ---------------------- | ------ | ------------------------------------ |
   | `docs/live/hop4.md:1`  | MEM-05 | `hop5.md` is a fifth hop             |
   | `docs/live/index.md:1` | MEM-01 | `gone.md` does not exist             |
   | `docs/live/index.md:3` | MEM-03 | the import of `quoted.md` is in code |
   | `CLAUDE.md`            | MEM-09 | nothing imports `.claude/AGENTS.md`  |

2. Run `/context`, then `/memory`. Both show `docs/live/index.md`, `hop2.md`, `hop3.md` and `hop4.md` as loaded, where they list imported files at all.
3. Neither shows `docs/live/gone.md`, `docs/live/quoted.md`, `docs/live/hop5.md` or `.claude/AGENTS.md`. If one does, `doctor` is wrong about this Claude Code version: that blocks the release.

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
3. Take both out again, since the marketplace is added for all your projects:

   ```sh
   claude plugin uninstall archkeeper@archkeeper --scope local
   claude plugin marketplace remove archkeeper
   ```

If you use the plugin yourself, `marketplace add` meets the one you have: remove it first, and add `arbindpd96/archkeeper` without a branch again at the end.

## When you are done

Exit Claude Code. Both copies are in the temporary folder that `echo "$live"` names; the kit wrote nothing outside them.
