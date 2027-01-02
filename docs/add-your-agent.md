# Add your agent

You use a coding agent that `--agents` does not know? You can add it with one small file, and without any code. Most of the work is reading what your agent says about itself.

## Maybe you need nothing

`setup` writes `AGENTS.md` in every project.

- **Your agent reads `AGENTS.md`:** it has the rules already.
- **It also looks for skills in `.agents/skills/`:** run `npx archkeeper setup --agents codex`. It writes the skills there, and any agent can read them. Only the report calls it Codex.
- **It reads another file of its own:** write one line in that file that points to `AGENTS.md`, in the form your agent understands.

Adding it here gives the next person its name in `--agents`, a question when their project has its files, and a page that says what works.

## 1. Find four facts

Look in the agent's own documentation, not in a blog post. Keep the address of each page and the date you read it.

1. **Rules:** does it read `AGENTS.md` by itself? If not, which file does it read, and can that file import `AGENTS.md`?
2. **Skills:** does it look in `.agents/skills/`, in `.claude/skills/`, or in neither?
3. **Hooks:** does it read `.claude/settings.json`? archkeeper's hooks stand there, and an agent that runs them in its own way may block your work.
4. **What it starts:** which of its files in a project can hold hooks, commands or servers? [`scan`](scan.md) names them to people who downloaded a project.

## 2. Write the file

Get the repository as [CONTRIBUTING](../CONTRIBUTING.md#your-first-contribution-in-15-minutes) says. The example is an agent we made up, Sunday Coder. Its file is `packs/agents/sunday.json`, so people type `--agents sunday`:

```json
{
  "name": "Sunday Coder",
  "foundBy": [".sunday"],
  "rules": "AGENTS.md",
  "skills": ".agents/skills/",
  "claudeHooks": "not read",
  "runs": [{ "path": ".sunday/settings.json", "holds": "settings" }],
  "sources": {
    "read": "2027-01-02",
    "rules": "https://example.com/docs/rules",
    "skills": "https://example.com/docs/skills",
    "hooks": "https://example.com/docs/hooks"
  }
}
```

- **`name`:** what people read, at most four words and 30 characters.
- **`foundBy`:** files or folders that only a project with this agent has. `setup` asks about the agent when it finds one.
- **`rules`:** `AGENTS.md` if it reads that file by itself. If it has a file of its own, write the line that imports the rules there: `@./AGENTS.md` or `@AGENTS.md`.
- **`skills`:** `.agents/skills/` or `.claude/skills/`. Write `none` if it looks in neither: then it has the rules, and `setup` says nothing about skills.
- **`claudeHooks`:** `not read`, `may block` if it runs the hooks in `.claude/settings.json`, or `unknown`.
- **`runs`:** the files of your fourth fact, or `[]`. `holds` is one of `hooks`, `hook folder`, `servers`, `settings`, `server settings`, `permissions` and `cloud setup`. `settings` can hold hooks and servers, and `server settings` can hold servers, plugins and permissions.
- **`sources`:** the day you read the pages, and their addresses.

**A file of its own** gets its name from yours: `gemini.json` gives `GEMINI.md`, so `sunday.json` would give `SUNDAY.md`. Add it to `SHIPPED_BLOCKS` in `test/agent-files.test.ts` too. Your agent reads a file with another name, or can't import? Then [open an issue](https://github.com/arbindpd96/archkeeper/issues/new/choose) with your four facts, because that needs a change in the code.

## 3. See that it works

```bash
npm run build
node dist/cli.mjs setup --dry-run --agents sunday --cwd examples/ts-app
```

This writes nothing. A mistake in your file stops it, with the name of the field. Near the end it must name your agent, and the folder that it really reads:

```text
Other agents, by their own documentation:
  Sunday Coder    reads AGENTS.md as it is and the skills in .agents/skills/
```

**You have the agent on your computer?** Then try it, because that is worth more than all of the above. Set up a copy of the example, and name your agent, because without `--agents` its skills are not written:

```bash
cp -r examples/ts-app ../try-agent
node dist/cli.mjs setup --yes --agents sunday --cwd ../try-agent
```

Open the copy in your agent. Ask it "Which project rules do you follow?" and look whether it lists the skills. Write down its version and what you saw, also if it did not work.

## 4. Write down where you know it from

- **[Other coding agents](other-agents.md#what-works-where):** a row in the table, in the order of the file names. Under "Checked", write "Per its documentation", or "Tried by hand" with the version and the date.
- **[What other coding agents read](research/other-agents.md):** a row in the summary, a short part about your agent, and the addresses under "Sources" with the date.

Then run the tests. If the row is missing or does not fit your file, they show what it must say:

```bash
npx vitest run test/agent-files.test.ts
npm run package -- --update
```

The second command adds your file to the list of what the package holds.

## 5. Open the pull request

Run `npm run changeset`, choose minor, and write one sentence, such as "`setup --agents sunday` sets up Sunday Coder too." Commit, push and open the pull request as CONTRIBUTING shows. A good title is `feat(packs): add Sunday Coder to --agents`.

Put into the text the four facts with their addresses, and what you saw if you tried it.

## What is not possible yet

- **No guards, no memory hooks.** They are programs that Claude Code starts. They read what Claude Code sends and answer in the form it expects. Another agent starts other programs at other moments, or none, so each one needs hooks of its own. Until then, only your agent's own approvals stop a dangerous command.
- **No agent without a change here.** You cannot name an agent of your own in a project's config.
- **No setup without Claude Code.** `setup` always writes the files in `.claude/` too.
