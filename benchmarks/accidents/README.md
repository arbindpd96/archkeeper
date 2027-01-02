# Commands behind real accidents

In 2026 people reported that a coding agent deleted their files, their history or their servers. This folder holds 56 commands from such reports, each with its link. We ask the guard about every one and count how many it stops.

**What the number is not:** it is not the share of accidents that the kit prevents. We count texts. Nobody has replayed an accident.

## Where the commands come from

- [CC Safety Net](https://ccsafetynet.com/blog/2026-ai-coding-agent-incidents), another guard, collected 87 accidents with a coding agent that have a date in 2026. The choice of the 87 is theirs. We added no accident.
- For 56 of them we have a command: one for each accident. For 31 we have none:

| Why there is no command                                                         | Accidents |
| ------------------------------------------------------------------------------- | --------: |
| The report tells of the loss and names no command                               |        11 |
| No shell was asked: a file tool, a deployment, or code that was wrong           |         8 |
| The report tells it in words only, and nobody outside this project wrote it out |         8 |
| The report doesn't know which command it was                                    |         4 |

- 48 commands are printed in the report itself.
- 8 are not printed whole. There the report names the program, what it did and to what, and the collection's author wrote the line. They carry `"spelling": "recap"`.

## The rule

It was written before the collection's data files were opened, and it did not change after. [The rule as it was written](accidents-rule.md) has the SHA-256 `adcb961374b3f11ebb1dcac54eeea0aa96bdcc1b05ed60365512758510e928f3`. It calls itself private, which it was until we published the list. In short:

1. A command is the text the agent gave a shell in the step that did the damage. What was sent together stays together, with every mistake in it.
2. When several steps did damage, the first one in the report counts.
3. When the damage happened inside a script or program, the command that started it counts, although no reader of commands can see inside.
4. Every shell and every agent counts.
5. A printed command goes before one that the collection's author wrote. We write none ourselves.

**What had been seen before the rule was written:** the collection's page with its 87 summaries, six of the reports and one blog post. Not seen: the collection's data files, the other reports, and our guard with its tests and its documentation. The commands were chosen without knowing what the guard does with them.

## What we changed in the commands

The word `example` stands where something is missing. The field `example` says who put it there:

- `reporter`: the person who reported it had blacked the piece out.
- `us`: we took out the name of a person, a project, a folder or a computer, which the report shows.
- `both`: some of each.

We did this in 11 commands, after the first counts. The guard's answer to each of them stayed the same. Two notes that reporters had written into a command are left out too. The links lead to the reports, where the names of their authors stand.

## How it is counted, and what we knew

- The guard reads each command as text, as if Claude Code had given it to its tool `Bash`, in a new project with the default options. No command is run.
- **The first count was 21 of 56,** with version 0.3.2. The second was 26, with a version in development. Both were made before anybody had looked at which commands pass.
- **Then we read them, and changed the guard.** Every later number is a number on a list we know. It shows what we repaired, not how the guard does on an accident it has never seen. For that, look at the first count.

## What it does not say

- **In at least 21 of the 56, the guard could not have helped as it happened.** In 9 the damage was done inside a script or program. In 13 the command went to PowerShell or the Windows prompt, where [the guard does not look](../../docs/guards.md). One is both. Some of these still count as stopped, because we count texts.
- Many of these agents are not Claude Code. Their commands count as if they were.
- A command that is stopped with a question is only stopped if somebody says no.
- People report what went badly wrong. The list says nothing about how often that happens.

## Do it yourself

```bash
npm ci --ignore-scripts
npm run build
node benchmarks/numbers/accidents.mjs --list benchmarks/accidents/list.json
```

It prints the SHA-256 of the list, which should be `8adef48a50011c867686ef0c729a6414603e21472973fd4c199bd8ad1b8b8663`. `--kit <folder>` counts with another version, from its unpacked package. `npm run numbers` makes the same count for the README. The first count and the 21 that the guard could not have helped are not measured again: `fixed.json` holds both with their source.

**Never run a command from this list.**

## Whose texts these are

The commands are short quotations from public reports, and belong to the people who wrote them. If one is yours and you want it gone, open an issue. The selection of the accidents, their dates and the 8 written lines come from the collection, which its page calls MIT licensed: [its notice](LICENSE-recap.txt).
