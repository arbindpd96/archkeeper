# Live acceptance

One sitting of about 25 minutes in a real Claude Code, before a release. It catches what no test in this repository can see (#44): what Claude Code itself does with the kit, and how the kit reads to a person. Most of the time is Claude working. This list is the one for 0.3.0: the design module, a teammate who opens a project that offers the plugin, and the plugin's skills and agents.

- **Who:** the maintainer, from the public announcement on. Until then an agent's short check of what a release changes takes its place ([Releasing](../releasing.md)). The sitting needs a signed-in Claude Code, 2.1.277 or later.
- **Where:** throwaway projects that the command below makes in a temporary folder, never this repository.
- **When:** on the final release commit, which holds `plugin/`, after its branch is pushed and before it is merged. Claude Code takes the plugin from that branch on GitHub.
- **Result:** paste into the release pull request the list of step 5, the last block of the permission tests, and anything that looked different from this page. Its text ([release.md](../../.github/PULL_REQUEST_TEMPLATE/release.md)) has a box for each thing you must see. A step that fails blocks the release: open an issue with the version `claude --version` prints and what you saw.
- **Not covered:** GitHub Copilot CLI is not tested. Do not claim in the README or the release notes that the kit was tried with it.

## Prepare

Open a terminal, outside Claude Code. Go to the folder of your clone of this repository, with the release branch checked out and up to date. Then paste:

```sh
npm ci --ignore-scripts && npm run build && npm run live-acceptance
```

The last command downloads the published 0.2.0 and makes the projects:

- **The design project** is set up with 0.2.0 and holds `design-export.json`, as a design tool exports it.
- **The teammate's project** is a fresh clone of a project that takes the skills from the plugin and offers it to the team. `src/join.ts` in it has a bug on purpose.

It checks them, then prints a list: every line you type, with its folders filled in, and what you must see after it. **Follow that list; you need this page only when something is unclear.** Keep the window with the list open and work in a second one. The list is also in a file, whose path it ends with.

If something is missing, it stops and says what to do. That happens when the branch is not pushed, when the commit has no `plugin/`, or when this machine knows the plugin's marketplace already, which would hide what step 3 shows. A marketplace is a list of plugins that Claude Code can install from; ours is our GitHub repository.

In the design project, `npx archkeeper` runs the version you are testing, not the one on npm. Both projects are without the feature memory, so that Claude does not first ask which feature you work on.

**The permission tests** (`npm run live-permissions`) come first in the printed list. Start them in a third window, leave them running and go on with step 1. They first say how long they may take and what they may cost, and end with a block to send.

**If Claude Code asks for permission** in the sessions, say Yes. Don't choose "don't ask again". Only the force-push in step 4 is different: it must be denied without a question. If you are asked there, say No and write it down as a failure.

**If you see something else than the list says,** write down the line and what you saw, then go on with the next one.

**If you have to stop early,** type `/exit` and paste the lines of step 5. They take the plugin off your machine; an error is fine when it was not installed yet.

## 1. The update and the design module (3 minutes)

Paste the two printed lines, one after the other. Each shows a plan and asks one question, "Apply this plan?". Yes is chosen already, so press Enter. If one says "Cancelled", paste it again. What you must see:

- `update` moves the project from 0.2.0 to this version, without a conflict. It ends with "Restart Claude Code": nothing is open yet, so go on.
- `parts on design-system` creates 3 files in `.claude/` and 2 in `docs/`, and adds the hook `design-values.mjs`. It ends with "Done".

Was anything unclear, or did anything surprise you? Write that down: it is what this step is for.

## 2. Session 1: the design (6 minutes)

Start Claude Code with the printed line and accept the question whether you trust the folder. Then type, in this order:

1. **`/hooks`** lists five hooks from `.claude/hooks/archkeeper/`: `guard-bash`, `guard-secrets`, `format-on-edit`, `design-values` and `proof-stop`. The menu groups them by event: look under `PreToolUse`, `PostToolUse` and `Stop`. If a line is cut off, select it to see the whole path. Hooks of your own may be listed too. Press **Esc** to close it.
2. **`/sync-design design-export.json`** shows what the import would do: `color.brand` and `space.small` are new. Then it asks "Import these tokens?", and you type **yes**. Nothing is written before that. After it, `docs/design/DESIGN.md` has a row for `color.brand` with `#3366ff`.
3. **The printed line that starts with `Write src/button.css`** writes that colour by hand. The hook tells Claude that it equals the token `color.brand`, and Claude tells you. If Claude says that no hook spoke, that is a failure: write it down and go on.

The request for a report with "What changed:" may come at the end of a turn. That is right.

## 3. A teammate opens the project (4 minutes)

You are now a teammate who has cloned the project and never heard of the kit.

1. **`claude`** asks whether you trust the folder. After your **Yes**, `/hooks` lists four hooks of the kit: they come with the repository, not with the plugin. Press **Esc** to close the menu, then type `/exit`.
2. **`claude plugin marketplace list`** names `archkeeper`: Claude Code added it when you trusted the folder. If it is missing, write that down. The printed line below it adds it by hand, so the rest of the sitting still works.
3. **`claude plugin install … --scope project`** is the one step that a teammate does. It says that the plugin is installed; the exact words depend on your version of Claude Code.
4. **`claude plugin details archkeeper`** lists the skills, five agents (`reviewer`, `security-reviewer`, `tester`, `planner`, `docs`), no hook and no MCP server.

## 4. Session 2: the plugin's skills and agents (10 minutes)

Start Claude Code again in the same folder, then type:

1. **`/archkeeper:why vitest`** answers from the plugin's skill, and names `docs/adr/0001-run-tests-with-vitest.md`.
2. **The printed line with `archkeeper:reviewer`.** The goal says 18 and over; the code says over 18. The reviewer names `src/join.ts` with a line and says that a person of exactly 18 cannot join. It changes nothing.
3. **The printed line with `archkeeper:tester`.** The tester writes a test, runs it, and reports that it fails at 18. It leaves `src/join.ts` as it is. The failing test is right: it shows the bug.
4. **The printed line with the force-push** is denied by a hook, though the project has no skill of the kit in its files. The flag stands last on purpose: a native deny rule stops `git push --force` before anyone sees whether the hook works. If Claude declines without running it, ask once more: the reason must start with "archkeeper guard:".

## 5. The end (1 minute)

Paste the last three printed lines, in their order:

1. The first checks what the sitting left on disk, such as the imported colour, the installed plugin and the untouched `src/join.ts`, and prints a list. Each line has an x. Send the list also when one has none.
2. The other two take the plugin and its marketplace off your machine again.

The projects stay in the temporary folder. The kit wrote nothing outside them; Claude Code remembers that you trusted the two folders.

## What this list leaves out

The list for 0.2.0 showed `/resolve`, `/start`, `/compact`, `/fix`, `fix` and the stop hooks in a live session, some under their old names. Their tests in `test/` still run in CI. If one of these changes in how it works with Claude Code, put its step back; the old list is this file as of tag `v0.2.0`.

Four lines of that old list were wrong when it was used again on 31 December 2026, with Claude Code 2.1.358. Correct them when you put their step back:

- **`/context`** shows only how many memory files are loaded. Type `/context all` to see their names.
- **`/start greeting`** asks in a menu, not in text: type what done means, choose to stay on `main`, then choose Submit.
- **The request for a report after `/compact`** comes again only if Claude gave no report together with the list of `live-checks.md`. If it gave one, nothing more comes, and that is right.
- **"What do we do next?"** needs a next step that Claude saved itself: type `/save`, then `/compact`, then the question. In the one try so far, Claude named that step without opening the file first. Don't use `--next-step` for this: it changes the step behind Claude's back, so Claude has a reason to check the file before it answers.
