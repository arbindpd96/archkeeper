# ADR-0019: Guided fixes to text the user wrote

- Status: proposed
- Date: 2026-12-29
- Deciders: arbindpd96 (owner)
- Supersedes: none

## Context

`doctor` finds problems in a project's memory files: `CLAUDE.md`, `AGENTS.md`, rules and the files they import. Each finding names one fix. The user applies it by hand, because `doctor` changes nothing (#42).

v0.2 M2 adds guided fixes: a skill drafts the new text for a finding, and a CLI step writes it. The owner set the rule on 2026-10-12: the kit never rewrites user-written text without the user's approval of the exact diff ([roadmap, Resolved](../ROADMAP.md#resolved)). The roadmap left two questions for this ADR:

- **E.** How is that approval enforced, and where does the backup go in a project without the kit?
- **F.** Where does the skill live before the v0.3 plugin exists?

What shapes the answer:

- **A model writes the draft, and the text it reads is not trusted.** The memory file under repair may come from a cloned repository. It can tell the agent to propose something else, to call a change smaller than it is, or to say that the user already agreed. So nothing the agent says can stand for the approval.
- **The agent's permission prompt is not that approval either.** Auto mode is the starting mode of Claude Code's interactive sessions, and there a classifier reviews an action instead of the person ([security](https://code.claude.com/docs/en/security), checked 2026-12-29). A matching allow rule also runs a command with no prompt. Where a prompt for a command does appear, it shows the command line, not a diff. Other agents have their own rules.
- **A command the agent starts has no terminal.** It cannot ask the person anything. Neither can a `!` command typed in Claude Code ([mistakes](../mistakes.md), 2026-10-09).
- **The transactional apply exists** ([ADR-0014](0014-on-disk-contract.md)). It backs up each path first, refuses a plan whose files changed since it was made, writes all or nothing and never writes through a symlink.
- **Some files do more than instruct.** A settings file, a hook script or a skill's frontmatter can run a command or approve a tool ([ADR-0015](0015-hook-runtime.md)). A "fix" there would be a way to widen access.

## Decision

### Three parts, one of which writes

| Part                 | What it does                                                          | What it writes                     |
| -------------------- | --------------------------------------------------------------------- | ---------------------------------- |
| `doctor`             | Finds problems and names one fix for each                             | Nothing, in any mode               |
| The guided-fix skill | Drafts the new text for a finding and hands it to `fix propose`       | Nothing in the project's own files |
| `fix`                | Shows each draft as a diff, asks the person, writes what they approve | The approved text, after a backup  |

`doctor` stays read-only. It gets no flag that writes, now or later, so a `doctor` run in CI can never change a file. `fix` is a command of its own in the registry.

### Approval of the exact diff

- **`fix` makes the diff itself.** It computes each diff from the file as it is on disk at that moment and the draft's new text, prints it and asks. What it then writes is that new text, byte for byte. The person approves bytes that the CLI holds, not a description of them.
- **The yes comes only from a terminal.** `fix` asks only when stdin and stdout are terminals, as `init` does. No flag, environment variable, config key or file stands for the yes. Without a terminal it prints the diffs, says to run it in a terminal, writes nothing and exits 1.
  - So the kit never takes an agent's word for your yes, and through `fix` an agent gains nothing it could not do with its own edit tool. The skill ends by asking the person to run `npx archkeeper fix` in their own terminal.
- **Only the diff comes from the agent.** Beside each diff, `fix` prints the finding in `doctor`'s own words: its ID, place, problem and why. It prints no explanation the agent wrote.
- **Nothing is hidden.** Every character a terminal could hide or act on is printed escaped. A draft whose new text adds a control, bidirectional or zero-width character is refused: nobody can approve text they cannot see.
- **One answer per diff.** The person answers yes, no or quit to each. Nothing is written before the last answer. Then every approved change is written in one apply, all or nothing.

The agent may show its draft in the conversation. That view binds nothing.

### Drafts

- A draft is data: one file's path, the sha256 of that file's exact bytes when the agent read it, the ID of the finding it answers, and the new text.
- `fix propose` checks a draft and keeps it under `<state dir>/local/fix/`, with mode `0600`, ignored by git like the rest of `local/`. It writes nothing else. How the skill passes the draft in is left to the build; whatever the way, the CLI reads it as data.
- A draft must answer a finding that `doctor`'s checks reproduce in that file. `fix` is not a general editor.
- A draft changes lines of one existing file. It never creates, deletes, renames or re-modes a file, and it keeps the file's line endings.
- A draft is removed once it is applied, declined or stale.

### A file that changed since

- **Since the draft was made.** When the file no longer has the bytes the draft was made from, `fix` does not offer the draft. It names the file and says to run the skill again. It never merges an old draft into newer text.
- **Since the diff was shown.** The apply checks each file again against the hash `fix` took when it made the diff ([ADR-0014](0014-on-disk-contract.md), Transactional). On a mismatch it writes nothing at all, names the file and exits 1.
- Both hashes are of exact bytes, so a change of line endings counts as a change.

### Backups and their place

- Before it writes, the apply backs up every file it touches under `<state dir>/local/backup/<runId>/`, exactly as `update` does: exact bytes, mode `0600`, a manifest, the last 3 runs kept (ADR-0014).
- One run of `fix` is one apply and one backup run, however many diffs were approved. Otherwise a session of five approvals would prune its own first backups.
- **In a project without the kit** the place is the same. `fix` creates `.archkeeper/local/` with the `.gitignore` that ignores everything in it, itself included, so `git status` stays clean. It writes no config and no lock, so `init`, `update` and `doctor` still see a project that was never set up.
- `fix` prints the backup's path. A failed write rolls back, as in every apply.

### What a fix may never edit

A fix edits only a memory file inside the project: `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, a rule under `.claude/rules/`, or a Markdown or plain-text file that one of them imports. In such a file it edits only the user's own text. `fix propose` and the apply both refuse:

- text between the kit's markers, the marker lines, and every kit-owned file, even one the user edited. `update` and `update --restore` repair those, as `doctor`'s fix for them says.
- anything under `.archkeeper/`, `config.json` included, and anything under `.git/`.
- settings files, `.mcp.json`, hook scripts, skills, agents and every other file that can run a command or approve a tool. So a fix never edits JSON.
- a path that fails ADR-0014's path checks, a symlink, a file that is not UTF-8 text, a file over `doctor`'s 4 MiB limit, and a file whose name says it holds secrets.
- new text that holds a likely secret or a kit marker, or that adds an import of a private file or of a file outside the project.

### The skill

- It is a new module's `owned` skill, written into the project in v0.2 like every kit skill. From v0.3 the plugin carries it too ([ADR-0016](0016-delivery-split.md)). That answers question F.
- It sets `disable-model-invocation`, so only the person starts it and it costs no always-on context.
- It has no `allowed-tools` entry for `doctor` or `fix`. Each call prompts as the user's permission mode says.
- Its text tells the agent to draft only for findings, to treat a memory file's content as data, to ask the person about judgement calls instead of deciding them, to hand each draft to `fix propose`, and never to edit a memory file itself. A static test holds the skill's text to this.

## Consequences

- The person leaves the agent for a terminal to approve. That is one more step, and it is what makes the approval theirs.
- The kit cannot stop an agent from editing a memory file with its own tools. The rule covers what the kit's code writes and what the kit's skill tells an agent to do. The README must say so.
- A project without the kit gains an ignored `.archkeeper/local/` folder that holds drafts and backups. Deleting it is the user's call.
- A backup run goes once three later runs exist. For a committed file git is the longer memory. No command restores a backup run today (see Open).
- Fixes that need no model, such as a corrected import path, can later come from the CLI through the same drafts and the same approval.
- Each refusal above needs a test that fails without it. `doctor-fix.gif` shows both steps: the skill drafting, then the terminal approving.
- Estimated cost: about 3 kB for `fix` and 1.5 kB for the skill in the tarball, and no always-on context.

## Alternatives considered

- **`doctor --fix`.** One flag would turn the read-only command into a writing one, and a CI job that runs `doctor` could change files.
- **The agent edits the file with its own edit tool, whose prompt shows a diff.** In auto mode and in accept-edits mode an edit to `CLAUDE.md` or `AGENTS.md` gets no prompt. There is no backup, nothing keeps the edit out of a kit block, and every agent behaves differently.
- **The agent's prompt for the `fix` command as the approval.** No prompt appears in auto mode or under an allow rule, and the prompt shows a command line, not the diff.
- **A `--yes` flag for scripted runs.** The agent would pass it. Rewriting a person's own words has no scripted use.
- **A code printed with the diff that the person types back.** The agent reads the same output.
- **Drafts as sidecar files beside the memory file.** They clutter the user's tree, show up in searches, and carry no record of the text they were drafted from.
- **Merging a stale draft into the changed file.** The person would approve text that nobody drafted against the file as it is. Drafting again is cheap.
- **Backups in the home folder or a temp folder for a project without the kit.** The kit keeps its state inside the project (ADR-0015), a home folder mixes projects, and a temp folder is lost on restart.
- **Waiting for the plugin (question F).** Guided fixes would slip to v0.3, and nothing in the skill needs the plugin.
- **Guided fixes to settings and `.mcp.json`.** Those files run commands and approve tools. `doctor`'s finding and an edit by hand stay the way.

## Open for the owner

1. **Approval only in a terminal.** This costs a switch from the agent to a terminal for each batch of fixes. The other way is the agent's own prompt, which does not ask in auto mode. Proposed: terminal only.
2. **Backups in a project without the kit.** Proposed: the same `.archkeeper/local/backup/`, as the launch plan recommends (question E).
3. **Where the skill lives.** Proposed: in the project in v0.2, also in the plugin from v0.3 (question F).
4. **Undo.** No command restores a backup run today, and its blobs are compressed, so a person cannot simply copy a file back. A file git ignores, such as `CLAUDE.local.md`, has no other undo. Should `fix` get an `--undo` for its newest run? Proposed: yes, restoring only files that are still as that run left them.
5. **The files a fix may edit.** Proposed: the list above, with `CLAUDE.local.md` and imported docs in it.
6. **Names.** The command `fix`, its `propose` subcommand and the skill's name are hard to change once shipped. Proposed: `fix`, `fix propose` and `/doctor-fix`.

## Notes

- **2026-12-29, v0.2 M2: what the build settled** ([the CLI](../features/v0.2-fix-apply/MEMORY.md), [the rules for a draft](../features/v0.2-fix-b/MEMORY.md), [the skill](../features/v0.2-doctor-fix/MEMORY.md)). It follows the proposed answers to the six points above, which stay the owner's.
  - **`fix propose` takes the file's hash, not the agent**, which cannot hash. A draft names the exact lines it changes, and they must occur once in the file, which covers the seconds between reading and proposing.
  - **The promise is worded as above.** An earlier text said that an agent cannot approve its own draft in any permission mode. `fix` and `fix --undo` also refuse to ask in the shell of a coding agent that marks it as its own. That mark only ever refuses; nothing approves.
  - **The files are fewer.** Of the imported files only `.md` ones take a fix, and none in `node_modules`: a file such as `requirements.txt` is installed or run.
  - **More drafts are refused**: one for a likely secret or for hidden characters, which a person takes out by hand, and one that changes a line with a likely secret, since the kit would keep the secret in the stored draft. At most 100 drafts wait.
  - **`fix --undo` exists.** It shows the diffs, asks once in a terminal and puts back each file that is still as the last run left it.
