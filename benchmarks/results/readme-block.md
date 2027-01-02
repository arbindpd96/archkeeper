<!-- measured:begin -->
<!-- prettier-ignore-start -->

**A script writes these numbers, and the bad ones stay in.** Version 0.4.0, 2 January 2027. [How we measure](benchmarks/README.md#the-numbers-in-the-readme) · [All numbers](benchmarks/results/numbers.json)

| What we measured | Result | What it means for you |
| --- | ---: | --- |
| Commands from public reports of accidents, stopped | **35 of 56** | Other people reported them, after they lost work or nearly did. We chose which ones to count. 10 are blocked, before 25 you are asked, and 21 pass. On our first count 21 were stopped. Then we read the list and changed the guard. We count texts: in at least 21 the damage happened where the guard cannot look, inside a program or in PowerShell. [Where they come from](benchmarks/accidents/README.md). |
| Everyday commands left alone | **1,559 of 1,599** | Build, test and other scripts of 17 public projects. You are asked before 7, and 33 are blocked: 31 of those delete a folder with `rm -rf`, which [you can allow](docs/guards.md#options). |
| Commands Claude Code typed, left alone | **0.3.2: 1,861 of 2,000 · 0.4.0: 1,912 of 2,000** | From its sessions in 15 public projects, most of them of one company, mostly in Go. In 0.4.0 you are asked before 61, and 27 are blocked. 25 of those only for words such as `rm -rf`, which [you can allow](docs/guards.md#options). [How they were drawn](benchmarks/agent-commands/README.md). |
| Projects the same after you remove it | **24 of 25** | Set up in 25 public projects, then removed. It edited 81 files of theirs; 1 came back different, by 1 byte in all. Only a backup stays, in a folder that git ignores. |
| Read by Claude at every start | **2,244 tokens** | About 1.1% of a session that holds 200,000. The smallest setup takes 1,498, the largest 2,494. Estimated: four characters are one token. |
| Wait before each command Claude runs | **55 ms** | A second has 1,000. Node.js alone needs 38 of them to start. Timed on a computer with macOS (arm64), Node.js 26.5.1. |
| Download | **360 kB** | No other package comes with it. It adds 57 files to a small project; 29 are its own records, for updates and removal. |

**Does Claude work better with it?** Not measured yet. [The rule that decides](benchmarks/scenarios/README.md#how-the-arms-are-compared) is public, and so are all tasks but one. That one becomes public with its first run. Three of those who worked on this version knew it. We will publish the result, whatever it shows.

<!-- prettier-ignore-end -->
<!-- measured:end -->
