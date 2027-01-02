---
'archkeeper': minor
---

`AGENTS.md` now names the build, test, lint and format commands of Rust, Go, .NET, Java, Zig, Ruby and PHP projects, and those of a `justfile`, `Makefile` or `Taskfile.yml`. Where one of them stands beside another language, each row says whose command it is. Beside an app with tests, Rust, Go, .NET and Java get rows only where the project's CI, pages or scripts run their tests. None of the new commands runs by itself.

With uv, a tool from a group or an extra that uv does not install by itself gets its name, such as `uv run --group test pytest`. A test script that keeps watching gives way to one beside it that ends, such as `test:ci`, or to a `make test`. Where there is none, its row says that it keeps watching.

`setup` and `update` also see the frameworks that only a workspace's packages use, so a workspace with React below its root gets the React rules at the next `update`. They name ruff as the formatter where the project says so. A package or a runner file that may not be read is left out with a warning.

In an npm, pnpm or Yarn workspace a line under the table says how to test a single package, such as `pnpm -C <folder> run test`. Claude Code asks before it runs, also with `relaxed`.
