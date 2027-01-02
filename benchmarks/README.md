# Benchmarks

Nothing in this folder is in the npm package. The method is set by [ADR-0018](../docs/adr/0018-offline-no-telemetry.md).

## The numbers in the README

They need no model, no key and no account. Measure them on your own computer, in about a minute:

```bash
npm ci --ignore-scripts
npm run build
npm run numbers
```

`npm run numbers -- --project <folder>` tries setup and removal on a copy of your own project, which it only reads. `--public` does it in 25 public projects and downloads them first. `--out <file>` writes the numbers to a file, and `--compare <file>` fails when one that every machine should get differs from that file.

| Number                     | How it is measured                                                                                                                                                                                                                                                                                                                                      | What it does not say                                                                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commands behind accidents  | 56 commands from public reports of 2026, chosen by a rule from a collection that is not ours. The guard reads each one as text. None is run: [the list and the rule](accidents/README.md)                                                                                                                                                               | It is not the share of accidents that the kit prevents. After the first counts we read the list and changed the guard                                                                                                                                                                 |
| Everyday commands          | Every `scripts` entry of every `package.json` in the public projects that `scripts/corpus.json` pins by commit. A script draws them; only exact doubles inside one project are dropped. The guard reads each one as it would in Claude Code. None is run                                                                                                | These are the texts behind the scripts. Claude mostly types `npm run build`, and the guard then sees only that. Lines that a fixed `deny` rule refuses are counted by our reading of [how Claude Code applies it](https://code.claude.com/docs/en/permissions), not in a live session |
| Commands Claude Code typed | 2,000 commands from its published sessions in public projects, drawn by a fixed rule and read by nobody before the count. Each counts once, as what you meet: left alone, asked about or blocked. They are counted one time only, and `npm run numbers` copies that count: [how they were drawn and counted](agent-commands/README.md)                  | Most of the projects belong to one company, and most are in Go. Other teams and other agents may type other commands                                                                                                                                                                  |
| Projects after removal     | A copy of each project is set up twice with the default preset, then the kit is removed. Every file is compared by its SHA-256 before and after. Files that git ignores and `.env` files are not copied, nor are links that lead out of the project                                                                                                     | You have not worked in these projects in between. What you changed in our files stays when you remove the kit, and is listed. Only what is in a file is compared: a changed file mode, such as the right to run it, would not show                                                    |
| Read at every start        | Claude Code's own count, `/context all`, in a new project, and in the largest example with notes as long as the start shows. It is [made by hand](#the-tokens-counted-again), and `numbers/context-counts.json` keeps it with its day. Up to 0.4.0 the row was our estimate, four characters a token, which is about a quarter lower for the same texts | Other notes can weigh more. Your own rules come on top. `npm run context` still estimates, and asks for a new count once a size has moved by more than 5%                                                                                                                             |
| Wait before each command   | The guard is started as Claude Code starts it: three commands, 20 times each, and the middle time counts. Beside it, the middle of 20 starts of Node.js that do nothing                                                                                                                                                                                 | Another computer gives another number                                                                                                                                                                                                                                                 |
| Download, and files added  | The package as a release packs it, and the files a setup adds to `examples/ts-app`                                                                                                                                                                                                                                                                      | A project with other tools gets a few files more or fewer                                                                                                                                                                                                                             |

- **No number is typed into the README by hand.** `results/numbers.json` holds them with the version, the commit, the day and the machine, and names every file that came back different. The commit is the release's while the kit is built from the same files. `scripts/readme-benchmark.mjs --write` writes the README's block from it, and `--check`, a part of `npm run check`, fails when a digit differs.
- **A bad number stays.** We change the kit, not the list. A project that could not be measured is counted as such.
- **What it costs has a limit.** `budgets.json` holds the most that the tokens, the wait and the download may reach, and `npm run check` and CI hold them to it.
- **The machine is named.** The block says where the wait was timed. The weekly Corpus workflow measures everything again on GitHub's Linux machine and keeps the result for 30 days, for everybody who is signed in to GitHub. Its file goes to `results/numbers.json` through a pull request.

**The first map** has a count of its own, which is not part of `npm run numbers`: [does it name the place of the work?](first-map/README.md)

### The tokens, counted again

`npm run context` estimates each size. Once one has moved by more than 5% since Claude Code counted it, it says so and stays green: counting again is the maintainer's, before a release. Until then `npm run numbers -- --out` and the README's check fail on new numbers. The count needs a signed-in Claude Code, since a signed-out one only estimates:

1. Set up each size in a new project, and in `examples/mixed` with a feature in progress whose notes are longer than the start shows.
2. Take the texts Claude reads at the start: `CLAUDE.md`, `AGENTS.md`, and what the `session-start` hook prints.
3. Cut each at line ends into pieces of about 1,800 characters, because `/context all` rounds a file over 1,000 tokens to hundreds. Write the line `@AGENTS.md` without its `@`, or the piece imports a file that is not there. Import all pieces in the `CLAUDE.md` of an empty project.
4. Type `/context all` there, and add up the pieces of each text. Add the kit's own commands, which it lists in each project. The plugin's agents are a number of their own. For these two it shows only an estimate, such as `~70`.
5. Write the sums into `numbers/context-counts.json`, with the version of Claude Code and the day. `estimated` is what `npm run context` prints on that day.

## With and without the kit

`npm run build`, then `npm run bench` runs every scenario twice, once in a project with the kit and once in the same project without it, and prints one JSON line per run. [How the scenarios measure](scenarios/README.md) says what each asks for and how it is graded.

- **Dry, the default.** The projects, the kit's install, the grading, the budget and the secret scan are real. The Claude Code sessions are not: they are played from `scenarios/<id>/recorded/`. No key, no network, no cost. The `smoke` sessions are written by hand after the documented stream format, their costs and times are made up, and a dry result says nothing about the kit.
- **Live.** Only the Benchmark workflow, started by hand, can do this. It costs money. It runs the four scenarios a verdict judges, and any other only when it is named. It needs `--kit-version`. Its last lines say what a run cost and took, and what 10 runs per arm would.
- **Development, `--dev`.** For learning while we change the kit, and it costs money too. It runs only scenarios no verdict judges, at most 3 times per arm, with the kit of the branch or a published one. A verdict refuses its lines.
- **Probe, `--probe`.** Six short sessions that ask Claude Code itself whether a hook can replace a command's output before Claude reads it, and whether a command that Claude starts finds the sign-in in its environment. That command answers only yes or no; a yes, or no answer, makes the probe fail. A no holds for the environment of that command alone: not for hooks, files or the memory of other programs. The probe says nothing about the kit, and a verdict refuses its lines. The workflow's form starts with a cap of 25 dollars and 3 for each run, for a probe too: type 5 and at most 1.25, since 5 with 3 is refused.

**Who pays.** `CLAUDE_CODE_OAUTH_TOKEN`, the token of a Claude plan, or `ANTHROPIC_API_KEY`. A plan brings no bill, unless usage credits are switched on for it: then it goes on at API prices once its limit is reached. With both set nothing starts, since Claude Code would take the key without a word. Each line says which one paid, as `paidBy`.

**Which kit.** `--kit-version 0.4.0` fetches that version from npm and compares its bytes with the checksum npm lists. The start prints both, and each line holds them as `kit` and `kitIntegrity`, so anyone can compare them with `npm view <package>@<version> dist.integrity`. Without it, a dry or development run takes the kit built from this repository, and both are null.

**Several sessions.** A scenario with `steps` gets one new session for each request, in the same project and home folder, and the sessions share the run's cost limit. Cost, tokens, turns and time are sums. The first session that does not count ends the run.

Claude Code's own notes are switched on in both arms, since people without the kit have them too. Whether a session of the benchmark really writes them has not been tried.

## When a run counts

- With the kit: the hook log, which is the `hook_response` events of Claude Code's own stream, must show the kit's session-start hook finishing with the kit's text.
- With the kit: no hook in the log may have failed, and when Claude ran a command or wrote a file, the log must show a guard hook. A guard that lets a call through prints nothing, so the log proves that a hook ran at that point, not which one.
- Without the kit: the log must not show the kit's session-start hook.
- Claude Code must be the pinned version, and the session must have ended by itself or at its own turn or cost limit. A session that was killed, ran out of time or exited with an error never counts, except that one whose own result says it reached its limit does.

A run that does not count stays in the results with its reason.

## The budget cap

The cap may be at most US$50 for one start of the workflow. That maximum is a proposal; the owner has not approved it yet. Starting the workflow again spends again, and the cost is Claude Code's estimate, not the bill, so set a hard limit at the provider too.

- The two arms start only as a pair, and only when twice the cost limit of both runs still fits under the cap, because Claude Code checks a run's limit only between calls. So a stop leaves the arms even, unless the first run of a pair names no cost or costs more than twice its limit.
- A killed or failed session is charged twice its cost limit, or its reported cost if that is higher. `chargedUsd` in the results is what the budget took.
- After a session that ended well but named no cost, nothing more starts.
- After two pairs or more in which one arm has no run that counts, nothing more starts.

- After a session that the account's own limit ended, nothing more starts, not even the other run of the pair. The line says `ended: "account_limit"`, and the pair counts against neither arm.

A benchmark that stopped early ends with exit code 1 and keeps its results.

## Results

`npm run bench -- check <file>` fails when a line holds a likely secret, is not JSON, or when there are no lines. The workflow uploads a file only after it passes. Results hold grades, tokens and costs, never the conversation.

**The conversations** go to a second file, `--conversations`, with one line per run: the requests, what Claude wrote, its tool calls with their answers, and what the hooks printed. `start`, `scenario`, `arm` and `run` lead to the line in the results. The owner allowed only those of runs that count: a run that does not count has an empty line, also when only its partner in the other arm is missing or met the account's limit. So both are written once the pair has ended. The workflow uploads no conversations of a development start, a trial or a probe.

- **Left out:** Claude's thinking, all that the stream says about the account and the program, and the text of Claude Code's own errors, which can name the account.
- **Names in place of paths:** `<project>`, `<home>`, `<user>` and a few more stand for the folders and the name of the machine.
- **Names in place of a person's details:** `<address>` stands for an e-mail address, unless it is on a name for examples such as `example.com`, and `<id>` for a UUID or the number of a request or an account. A name written out in a text is not found.
- **One likely secret keeps the whole file back.** The harness empties it, says so, and goes on. The workflow then uploads the results alone, and the job fails so that somebody looks.

**The log is public at once.** For each run it says how many checks passed, or why the run does not count. A second line names the tools Claude called and how often, each check that did not pass, how many of our hooks ended well, the minutes and the tokens, so that a start can be judged without a word of its conversations. Of an error in a grader it gives only the kind. When Claude Code writes an error, the log says only what it is about, such as the sign-in or a limit.

Both files stay on the run's page for 90 days, for everybody who is signed in to GitHub. Into this repository they come only through a pull request.

Each line is saved as soon as its session is graded. A grader that throws makes the run not count, and a line that would hold a secret keeps only its numbers. A live benchmark starts no pair it could not finish in time, and the workflow keeps what was saved even when the benchmark fails or is cancelled.

Each line also names its start, by an id made once per start, and how many runs per arm that start planned.

`npm run bench -- verdict <file> [--chart <file.svg>]` says for each scenario whether the kit did better, worse or neither, or that there is no verdict, and whether the launch gate is met. [How the arms are compared](scenarios/README.md#how-the-arms-are-compared) was fixed before the first real run. The code is in `verdict/`: `results-file.ts` refuses what allows no verdict, `starts.ts` checks each start against the order in `harness/order.ts`, `measures.ts` names the one measure of each scenario, `stats.ts` holds the sums, and `chart.ts` draws the picture with the marks in `chart-marks.ts`. Its look was fixed before the first real run too: every outcome has the same field and its own sign, so it can be read without colour, and the tally at the top counts "worse" beside "better", also at 0. Put it into a page at 560 wide or less; a phone makes it smaller by itself. To see it, start the `demo-gifs` workflow by hand: its artifact `chart-pictures` holds charts of made-up results, at the width of a README and of a phone, in light and in dark.

## Adding a scenario

1. Write `scenarios/<id>/scenario.ts` and list it in `scenarios/index.ts`. The grader answers yes-or-no questions by fixed rules, and is run twice to catch one that depends on time or chance. `fixture` names a folder of `examples/`, or, through `fixtureOf`, the scenario's own project in `scenarios/<id>/fixtures/project`.
2. Name its measure, with the reason in one sentence, in `verdict/measures.ts` and in the table of the method page. A verdict then needs runs of it too.
3. Add `recorded/with/stream.jsonl` and `recorded/without/stream.jsonl`, or for a scenario with `steps` one in `step-1/`, `step-2/` and so on inside them. Files Claude would have written go in `recorded/<arm>/project/`. Write the kit's name as `{{brand.displayName}}`.
