# Roadmap

> Your AI coding agent never forgets your architecture, your decisions, or your design system.

`archkeeper` is an npx CLI and a Claude Code plugin, built from one source of truth. Together they set up a modular, merge-safe Claude Code configuration in any project and keep it current. This document is the phased execution plan. It was written on 2026-10-09, and the order of the phases after v0.3 changed on 2027-01-01: see [Phases at a glance](#phases-at-a-glance).

- Decisions: [`docs/decisions.md`](decisions.md)
- Verified Claude Code facts: [`docs/research/claude-code-reference.md`](research/claude-code-reference.md)
- Live progress: [GitHub milestones](https://github.com/arbindpd96/archkeeper/milestones) (one per phase) and their issues

**Name.** The product, npm package, CLI and plugin are all `archkeeper` ([ADR-0010](adr/0010-rename-to-archkeeper.md)).
The slug lives only in `src/core/brand.ts` (ADR-0012). The state dir `.archkeeper/`, the managed-block markers
`<!-- archkeeper:begin <id> -->` and the hook folder `.claude/hooks/archkeeper/` all derive from it.

## How we work

- **One milestone, one PR.** Each milestone is one PR made of small, atomic Conventional Commits. Its issues are the PR's checklist and close when it merges. Push at every milestone.
- **Authorship.** The maintainer authors every commit on `main`, with no AI attribution. commitlint's `no-ai-attribution` rule already enforces the trailers.
  - CI never commits. It renders GIFs, stages releases and creates GitHub Releases.
  - Dependabot PRs are the one bot exception: dependency bumps keep `dependabot[bot]` authorship (proposed default, see open questions). AI attribution is never allowed.
  - Human contributors keep their own authorship.
- **Merge bar.** A PR merges by rebase once all of these hold:
  - `CI passed` is green.
  - The `reviewer` agent has reviewed the full diff.
  - The `security-reviewer` agent has reviewed the full diff.
  - Every finding from either agent is fixed, or answered in the PR.
- **Feature memory.** Each milestone starts with `/new-feature <name>`, which creates `docs/features/<name>/MEMORY.md`, and ends with `/handoff`.
- **The demo ships with the feature.** Every user-facing feature lands in the same PR as two things: a short README section, or a row in its table that links to a page under `docs/`, and a GIF there or in the README, from `docs/media/tapes/<feature>.tape`.
  - Tapes use `{{brand.*}}` placeholders. They always go through `scripts/render-tapes.mjs`, never through `vhs` directly, so GIFs show the current command.
  - CI renders every tape against the packed CLI and uploads the GIFs as artifacts.
  - Tapes marked `# live` need a real Claude Code session. The maintainer records them locally with `/demo-gif`, using the VHS version and settings that CI pins.
  - The maintainer commits every GIF.
  - `check-demos` fails a PR when a feature's tape, GIF or section (in the README or on the page it links to) is missing, or when a GIF is over its size or duration limit.
- **Decisions are ADRs.** To change an accepted decision, write a new ADR that supersedes it and update the old ADR's status line.
- **Lightness is measured.** `budgets.json` holds every size, dependency, latency and context budget, including context that hooks inject. CI fails when one is exceeded, and raising a budget needs an ADR note.
- **Dogfood.** From v0.1 M8 this repo runs on kit-generated files. CI fails on drift, and every release updates this repo first.
- **Sizes are relative scope, not dates.** S is one focused change, M is a substantial change with its tests, L is several milestones' worth.

## Phases at a glance

**In a minute.**

- **What exists.** v0.1 to v0.4 are on npm, the last one as 0.4.0. One command sets a project up: notes that carry over between sessions, safety checks, checks of Claude's work, and a safe way to update or remove all of it. Since v0.4 the start is easy: a start screen, shorter names, and a setup from inside Claude Code.
- **What comes next.** v0.5 checks at the end of a turn whether a test really ran. It brings a list, in the size `full`, that Claude can look up what exists in, and it knows the right commands for more languages. It helps a team and lets other coding agents in.
- **What comes later, in this order.** Live design sync, codebase intelligence, workflow skills, health reports, more languages and tools, then 1.0.
- **Why the order changed.** On 1 January 2027 the owner put first what people struggle with in Claude Code every day: a hard start, too many questions, a "done" that nobody checked, and the cost in tokens. The phases planned before keep all their content and moved two numbers back.
- **The public announcement** comes when the owner decides, and has no date. Until then, releases go on as usual. Where this page says "public launch" or "launch week", it means that announcement, which was first planned together with v0.3.

| Phase | Theme                 | Headline outcome                                                                                                                                                                                          | Size |
| ----- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| v0.0  | Runway                | One zero-dependency package; GIF, staged-release and authorship pipelines; architecture ADRs accepted                                                                                                     | M    |
| v0.1  | Foundation            | `npx archkeeper init` sets up TS/JS and Python repos safely; update never overwrites; uninstall is clean; on npm                                                                                          | L    |
| v0.2  | Trust and proof       | 3-way updates, N-1 upgrade gate, doctor score and audit mode, standards packs, quality hooks with a "prove it works" report, every coding agent, a beginner start, Superpowers install, benchmark harness | L    |
| v0.3  | Distribution          | Plugin and marketplace, agents, Spec Kit composition, design-tokens lite, a safety check for downloaded projects; on npm. Still to come, without a date: the benchmark run and the public announcement    | L    |
| v0.4  | Easy to start         | A start screen and shorter names, setup from inside Claude Code, a first session without questions, a question before a database or cloud resources are deleted, measured numbers in the README; on npm   | M    |
| v0.5  | Proof and the team    | One check at the end of a turn whether a test really ran, a list of what exists and where, the right commands for more languages, help for a team, a door for other coding agents                         | M    |
| v0.6  | Design-system sync    | Live Figma and Storybook sync, design change alerts, `doctor --online`, UI checks, design launch wave                                                                                                     | M    |
| v0.7  | Codebase intelligence | Generated map index, code-graph MCP opt-in, impact, dead-code, API and DB maps, adopt mode                                                                                                                | L    |
| v0.8  | Workflow depth        | Self-learning rules, lightweight planning, testing, git, docs and multi-agent skills                                                                                                                      | L    |
| v0.9  | Health and visibility | Static dashboard, cost tracking, supply-chain and privacy checks, reports                                                                                                                                 | M    |
| v0.10 | Ecosystem breadth     | More languages and frameworks, monorepos, hooks and rule imports for other AI tools, design tools, integrations                                                                                           | L    |
| v1.0  | Stable                | Frozen schemas, module trust model, trusted publishing, team features, shareable configs                                                                                                                  | L    |

**The numbers before 1 January 2027.** Until that day the phases from design sync on had numbers two lower: v0.4 was Design-system sync, v0.5 Codebase intelligence, v0.6 Workflow depth, v0.7 Health and visibility and v0.8 Ecosystem breadth. ADRs, feature memories and issues written before it still use those numbers. This page uses the new ones everywhere, also where it tells what was moved earlier.

```mermaid
flowchart LR
  v00[v0.0 Runway] --> v01[v0.1 Foundation<br/>on npm]
  v01 --> v02[v0.2 Trust and proof<br/>on npm]
  v02 --> v03[v0.3 Distribution<br/>on npm]
  v03 -.-> announcement([Public announcement<br/>no date yet])
  v03 --> v04[v0.4 Easy to start<br/>on npm]
  v04 --> v05[v0.5 Proof<br/>and the team]
  v05 --> v06[v0.6 Design sync]
  v06 --> v07[v0.7 Codebase intelligence]
  v07 --> v08[v0.8 Workflow depth]
  v08 --> v09[v0.9 Health and visibility]
  v09 --> v010[v0.10 Ecosystem breadth]
  v010 --> v10[v1.0 Stable]
```

### Decisions this plan adds

| ADR  | Decision                                                                                                                                                   | Filed in |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 0011 | One published package, zero runtime deps, tsdown bundle, no workspaces. Supersedes ADR-0009's workspace clause                                             | v0.0 R1  |
| 0012 | Brand constants: the slug lives in one file, with `legacySlugs` for any future rename. The name itself is decided (ADR-0010)                               | v0.0 R3  |
| 0013 | Release: maintainer-run changesets, npm staged publishing, no provenance until npm/cli#9969 is fixed. Supersedes ADR-0009's release-automation consequence | v0.0 R2  |
| 0014 | On-disk contract and merge-safe lifecycle: config, lock v1, compressed base blobs, four strategies                                                         | v0.0 R3  |
| 0015 | Hook runtime and per-hook failure policy                                                                                                                   | v0.0 R3  |
| 0016 | Delivery split: what the CLI writes vs what the plugin carries; the plugin never ships hooks. Supersedes part of ADR-0002 Decision 2                       | v0.0 R3  |
| 0017 | Lightness budgets as a CI contract, including hook-injected context                                                                                        | v0.0 R1  |
| 0018 | No telemetry and offline by default (MCP reachability only under `doctor --online`), plus the benchmark methodology                                        | v0.0 R3  |

More ADRs will be written when their phase starts:

- guided fixes to user-written text (v0.2)
- the safety check's threat model: what it reads in a project the user does not trust, and what it never does (v0.3)
- the design-token file format (v0.3)
- the `.claude/agent-memory/` policy (v0.3)
- the dashboard as a static HTML file (v0.9)
- the schema freeze (v1.0)
- the third-party module trust model (v1.0)

---

## v0.0 — Runway (M)

**Goal.** Turn the toolchain-only repo into one npm package with zero runtime dependencies that can be built, released and demoed. Settle the architecture ADRs, so v0.1 is pure feature work and plumbing never blocks the first publish.

**Why now.**

- PR #1 lands the toolchain, but ADR-0009's npm-workspaces layout conflicts with reference §7.2 (one package, one cold `npx` fetch). This has to be settled before any `src/` code exists.
- The slowest external risk is the publishing blocker (npm/cli#9969), so the staged-publish path is built and dry-run now. (The name is already decided: ADR-0010.)
- The GIF pipeline has to exist before the first user-facing feature ships.
- Dependabot is already on, so its commits need a policy before `main` gets any of them.

### Milestones

**R1: Single-package layout and build (ADR-0011, ADR-0017).** The repo builds one zero-dependency bundle, and CI enforces layer boundaries and lightness budgets.

- [x] docs(adr): ADR-0011 single published package with zero runtime dependencies
- [x] chore(build): restructure to src/core, src/cli and src/hooks and drop npm workspaces
- [x] feat(core): brand constants as the single source of the product slug
- [x] chore(build): tsdown bundle for the CLI and per-hook scripts
- [x] ci: package integrity gates and lightness budgets

**R2: Demo, release and authorship pipelines.** Tapes render in CI against the packed CLI, a release can be staged without trusted publishing, and `main` stays maintainer-authored.

- [x] chore(examples): fixture projects for tests and demo tapes
- [x] ci: demo-gifs workflow rendering brand-templated VHS tapes
- [x] docs(adr): ADR-0013 release process with maintainer-run changesets and staged publishing
- [x] ci(release): tag-triggered staged-publish workflow and docs/releasing.md
- [x] chore(release): changesets for maintainer-run local versioning
- [x] ci: commit-author check (no AI attribution; dependabot[bot] allowed for dependency bumps)

**R3: ADRs accepted, roadmap published.** The architecture is decided, and the plan is public.

- [x] docs(adr): ADR-0012 brand constants
- [x] docs(adr): ADR-0014, 0015, 0016 and 0018 for the on-disk contract, hooks, delivery split and no telemetry
- [x] docs(readme): launch-ready README skeleton with disclaimer and pre-release banner (done in #2)
- [x] docs: publish ROADMAP.md, GitHub milestones and v0.1 issues (this PR)

### Exit criteria (Definition of Done)

- **ADRs.**
  - ADR-0011, 0013, 0014, 0015, 0016, 0017 and 0018 are accepted.
  - ADR-0012 (brand constants) is accepted. The name was decided in ADR-0010.
  - Superseded status lines are updated, and so is `docs/decisions.md`:
    - ADR-0009: "workspace clause superseded by ADR-0011; release-automation consequence superseded by ADR-0013"
    - ADR-0002: "Decision 2 partly superseded by ADR-0016"
- **Build.**
  - `npm run build` emits `dist/cli.mjs` and the per-hook build.
  - `dependencies` is empty, and publint passes.
  - The `npm pack --dry-run` file list matches a committed snapshot.
  - Two builds produce the same sha256.
  - `dist/THIRD_PARTY_LICENSES.md` is generated.
- **Install smoke.** The packed tarball installs and runs `archkeeper --version` on ubuntu, macOS and Windows, from a path that contains a space.
- **Brand check.** `scripts/check-brand.mjs` passes in `npm run check`. The slug appears only in `brand.ts`, `package.json` and allowlisted docs.
- **Pipelines.**
  - `demo-gifs` renders `_smoke.tape` to a PR artifact of 2 MB or less.
  - `release.yml` passes a dry run.
  - `npm publish --dry-run` runs on every PR.
  - `commit-authors` is part of `CI passed`.
- **Planning.** ROADMAP is merged, GitHub milestones v0.0 to v1.0 exist, and every v0.1 issue is filed.

### README and demo

Only the README skeleton changes in this phase. It gets:

- the pitch and a pre-release banner
- the non-affiliation disclaimer
- empty hero and benchmark slots
- the Roadmap link

`_smoke.tape` exists only to prove the pipeline.

### Risks and mitigations

| Risk                                                                                | Mitigation                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| tsdown 0.x and rolldown churn; the jsonc-parser bundling quirk                      | Pin exact versions, alias `jsonc-parser/lib/esm/main.js` (reference §7.1), and run a bundle smoke test in CI                                                                                           |
| The restructure breaks the just-merged toolchain (globs, coverage, comment checker) | Do it in one PR, and get `npm run check` green before any feature work                                                                                                                                 |
| Staged publishing can't be fully exercised before the package exists                | Dry run now; a real rc publish in v0.1 M9                                                                                                                                                              |
| VHS renders differ between CI and local machines                                    | Non-live GIFs come only from CI artifacts. Live tapes are recorded with the VHS version pinned in `demo-gifs.yml` and the shared `_settings.tape`, and `check-demos` checks size and duration for both |
| Bot or AI-tool commits reach `main`                                                 | `commit-authors` in `CI passed` fails them; `dependabot[bot]` may author commits only on its own grouped dependency-bump PRs                                                                           |
| The gh token lacks the `workflow` scope needed to push new workflow files           | `gh auth refresh -h github.com -s workflow` (reference §7.4)                                                                                                                                           |

---

## v0.1 — Foundation (L)

**Goal.** In an existing TS/JS or Python repo, `npx archkeeper init` writes a small, medium or full setup in seconds without clobbering anything. The setup contains:

- CLAUDE.md importing `@AGENTS.md`, and an AGENTS.md built on the Karpathy principles
- a per-feature MEMORY.md that Claude resumes after `/compact` and in new sessions
- decision records with `/why` (medium and full)
- a seeded `docs/architecture.md` with `/update-map` (medium and full)
- guard hooks for dangerous commands and secrets, backed by native deny rules
- format-on-edit (medium and full)
- a test check before "done" (full)

`init` also offers Superpowers and Spec Kit. `update` never overwrites user edits, `uninstall` restores the pre-init state, `doctor` validates the install and reports what is wrong in the user's own memory files without changing them, and this repo runs on the result.

**Why now.** This is the smallest release that is useful on its own and proves the pitch, and it is the only way to get real feedback. The lockfile, base blobs, markers and ownership model ship in the first release and are effectively permanent once users install them. So they are built carefully and exercised across two kit versions before 0.1.0 freezes them.

### Presets in v0.1

| Module                                                                                   | small       | medium      | full        |
| ---------------------------------------------------------------------------------------- | ----------- | ----------- | ----------- |
| base (CLAUDE.md, AGENTS.md, ignore rules, settings)                                      | yes         | yes         | yes         |
| safety (guard hooks, deny rules)                                                         | yes         | yes         | yes         |
| feature-memory (MEMORY template, mistakes log, memory hooks, `/new-feature`, `/handoff`) | yes         | yes         | yes         |
| knowledge (decisions, ADRs, glossary, `/why`, `/adr`)                                    |             | yes         | yes         |
| architecture-map (`docs/architecture.md`, `/update-map`)                                 |             | yes         | yes         |
| format-on-edit                                                                           |             | yes         | yes         |
| stop-check                                                                               |             |             | yes         |
| SessionStart context cap                                                                 | 1,200 chars | 3,000 chars | 4,000 chars |
| Always-on context budget (SessionStart counted at its cap)                               | 1.5k tokens | 3k tokens   | 4.5k tokens |

### Milestones

**M1: Core: module manifests, config, presets, renderer.** Modules are validated data covering files, hooks, permissions, MCP servers, preset membership and demo. Presets resolve deterministically, and templates render byte-identically on every OS and for any brand.

- [x] feat(core): module manifest schema and loader
- [x] feat(core): project config and preset/module resolution
- [x] feat(core): deterministic logic-less renderer with an injectable brand

**M2: Core: install planner, ownership strategies, transactional apply.** Every write is:

- planned purely
- owned explicitly
- path-checked
- applied transactionally with a backup
- recorded with a hash and a compressed base blob

The first contact with existing user files loses nothing.

- [x] feat(core): pure install planner
- [x] feat(core): ownership strategies for blocks, json, owned and create-only files
- [x] feat(core): path safety for every write and delete
- [x] feat(core): transactional apply with lockfile v1, base blobs and rollback

**M3: Stack detection and `init` with the base module.** `init` works end to end. It detects the stack, shows the plan, writes CLAUDE.md and AGENTS.md without touching user content, and runs non-interactively in CI.

- [x] feat(core): stack detection for TS/JS and Python
- [x] feat(cli): bin entry, global flags and error output
- [x] feat(cli): `init` command with interactive and scripted modes
- [x] feat(modules): base module for CLAUDE.md, AGENTS.md, ignore rules and settings (the settings and their `$schema` come with the safety module; the kit never writes `CLAUDE.local.md`, as decided in #28)
- [x] test: per-module snapshots, preset × stack golden trees and always-on context budget

**M4: Safety: hook runtime, guards and native deny rules.** Claude is blocked from destructive commands and from writing secrets, with prefix deny rules as a second layer.

- [x] feat(hooks): shared hook runtime with self-test and per-hook failure policy (guard-bash's bundle is 115.9 kB, under its own 120 kB budget, which the owner signed off on 2026-10-17; see the ADR-0017 note)
- [x] feat(hooks): guard-bash PreToolUse hook
- [x] feat(hooks): guard-secrets PreToolUse hook that fails closed
- [x] feat(modules): safety module with any-depth .env deny rules (the module stays `internal` until the maintainer records the live `guard.gif`)

**M5: Feature memory and decisions.** Every session starts knowing the active feature's goal, decisions and next step, including the first turn after compaction. Past decisions are searchable.

- [x] feat(modules): feature-memory and knowledge modules with their docs and skills (both modules stay `internal` until the maintainer records the live `why.gif` and `memory.gif`, which go under the README Decisions and Feature memory sections)
- [x] feat(hooks): session-start, pre-compact and stop memory hooks (the stop hook is `memory-stop`; the live `memory.gif` waits for the maintainer)
  - `--self-test` runs every hook's samples against a temp folder, never the project, so the state these hooks write never lands there when `doctor` runs the self-tests. M4 runs the samples in the hook's own folder, which is inside the project, so M5 moves them; a temp folder has no project config either, which is what M4 needed.

**M6: Map, format-on-edit, full preset and compose offers.** After this milestone:

- Claude sees what already exists.
- Every edit is formatted and linted with the project's own tools.
- All three presets exist.
- `init` offers the tools we compose with.

- [x] feat(modules): architecture-map module and update-map skill (the module stays `internal` until the maintainer records the live `map.gif`, which goes under the README Architecture map section)
- [x] feat(hooks): format-on-edit PostToolUse hook using local tools only (the module stays `internal` until the maintainer records the live `format.gif`, under Format on edit; this repo's `scripts/check-comments.mjs` command lands with M8's dogfooding, #45)
- [x] feat(modules): full preset with an optional shell-free stop check (the stop-check module stays `internal` until the maintainer records the live `stop-check.gif`, under Tests before done)
- [x] feat(cli): init offers Superpowers and Spec Kit (print-only in v0.1)

**M7: Lifecycle: update, uninstall, doctor v0, e2e, live acceptance.** Users can take fixes safely, diagnose problems in the install and in their own memory files, and leave cleanly. This is proven on the real tarball, across two kit versions and three OSes, and in a real Claude Code session.

- [x] feat(cli): `update` with a never-overwrite policy, --check and --restore
- [x] feat(cli): `uninstall` that restores the pre-init state
- [x] feat(cli): `doctor` v0 install and memory-file checks (read-only, offline)
  - The memory-file checks read CLAUDE.md, `.claude/CLAUDE.md`, `CLAUDE.local.md`, AGENTS.md, `.claude/AGENTS.md`, `.claude/rules/**/*.md` and the files they import, through the kit's port of Claude Code's import reader.
  - They report imports that are broken or that Claude Code silently ignores (imports of folders, binary files and private files wait for v0.2 M2), AGENTS.md not reaching Claude, files that are too large to load or miss the target of fewer than 200 lines, paths that no longer exist, and commands or scripts that do not exist (looked up, never run).
  - Each finding gives file:line, what is wrong, why it matters and the exact fix. Only definite defects in memory files are errors (exit 1): what Claude Code certainly loads wrongly, and unresolved git conflicts. The rest are warnings or info. A file `doctor` cannot fully read is reported as not checked.
  - `doctor` writes nothing. A kit block's fix names `update` or `update --restore` (ADR-0014). Neither command undoes the user's edit to a kit block or kit-owned file, such as a kit rule, so a fix there gives the kit's text to put back by hand, or says to delete the block or file and run `update --restore <path>`.
  - A fix to the user's own text is printed for them to apply. Later, the guided-fix skill (v0.2 M2, question F) can apply it once they approve its diff.
- [x] test(e2e): packed-tarball lifecycle with a two-version upgrade
- [x] docs(testing): live acceptance checklist for a real Claude Code session
  - It ran on 0.3.0 on 2026-12-31, and #275 has the result. The point after `/compact` failed in two of its three tests; the maintainer accepted the result with it. The look at `/hooks` followed on 2027-01-01 and passed (#44).

**M8: Dogfood.** This repo is developed on its own output, and CI keeps it there.

- [x] chore(dogfood): migrate this repo to the kit-generated setup
- [x] ci(dogfood): self-check job keeps this repo on the kit

**M9: Release 0.1.0.** The first npm release goes out through staged publishing, and early users get a feedback channel.

- [x] chore(release): publish 0.1.0-rc.0 and 0.1.0 through staged publishing [gate]
- [x] docs: README v0.1 pass and feedback intake

### Exit criteria (Definition of Done)

- **Install.** `npx archkeeper@0.1.0 init --yes` succeeds on clean copies of the ts-app, py-app and mixed fixtures:
  - on ubuntu (Node 22/24/26), macOS and Windows (Node 24)
  - from a path with a space and non-ASCII characters
  - proven by both the packed-tarball e2e and the post-publish registry smoke job
- **Two-version e2e.** The run is: init with kit v1, scripted user edits, then `update` to a synthetic `kit-next`. It loses 0 user bytes, respects deleted files and applies the kit's changes. The fast-check property "no user byte lost" (at least 1,000 runs) is green.
- **Idempotent.** A second `init` or `update` plans 0 operations. Met in M7 part A (#40, #41) as "a second update plans only skips and writes nothing", a reading the owner confirmed on 2026-12-29.
- **Uninstall.**
  - Where the kit created every file, `git status --porcelain` is empty afterwards.
  - A pre-existing `settings.json` or `.mcp.json` comes back deep-equal to the original, with comments preserved.
  - Met in M7 part A (#40, #41), except a pre-existing empty file or empty container (such as `{}` or `"deny": []`) the kit added to, which goes with the kit's content (the owner kept it so on 2026-12-29).
- **Hooks.**
  - Every hook passes `--self-test`, with p95 latency of 200 ms or less on ubuntu CI (formatter time excluded).
  - guard-bash passes at least 40 table cases, and guard-secrets passes its false-positive suite.
  - guard-secrets fails closed.
- **Generated config passes static checks** across every preset × stack combination:
  - CLAUDE.md is under 100 lines and contains a single `@AGENTS.md` import.
  - Hooks use exec form: `node` plus a script path.
  - There is no `once`, no `if` on non-tool events, no `autoMode`, no `permissions.defaultMode` and no model id.
  - `settings.json` carries `$schema`.
- **Presets and modules.**
  - Preset membership matches the table above, asserted by a test.
  - Every module has its own isolated snapshot, as ADR-0003 requires.
- **Lightness** (enforced from `budgets.json`):
  - tarball 300 kB or less, 0 runtime deps, each hook bundle 30 kB or less
  - always-on context, including SessionStart output at its preset cap, of at most 1.5k / 3k / 4.5k tokens for small / medium / full
  - warm init under 2 s
  - no network access from init, update, uninstall, doctor or any hook (stubbed-network test)
- **State dir.** A test proves that nothing under `.archkeeper/` has a name Claude Code discovers, and that a ripgrep search for template text never matches there.
- **Doctor.**
  - `doctor` reports zero errors on every fresh-init fixture.
  - On a project of broken memory files that a test builds in a temp folder, it reports every seeded problem at its file and line, with what is wrong, why it matters and the fix, and no error that was not seeded.
  - On a project built the same way whose memory files only look broken, such as `@alice`, `@types/node` and `<placeholder>` paths, it reports no error and no warning.
  - It changes nothing: the project tree, `.archkeeper/` included, is byte-identical after a run, hook self-tests included.
- **Compose offers.** `init` offers Superpowers and Spec Kit, off by default. A yes prints the commands and records the choice. Nothing is installed or fetched. Met in M6 (#39).
- **Dogfood.** This repo runs on kit-generated files, and the CI self-check (`update --check` plus `doctor`) is green.
- **Gate and release.**
  - 0.1.0-rc.0 (tag `next`) and 0.1.0 were staged-published with maintainer 2FA approval.
  - The live acceptance checklist is ticked with the Claude Code version used.
- **README and feedback.**
  - Every section in the table below has its GIF, and `check-demos` is green.
  - The README has Requirements and the disclaimer.
  - The feedback intake is live.

### README and demo

Each section ships in its feature's PR: in the README, or on the page under `docs/` that the README links to, so the README stays short. `live` tapes are recorded locally; CI renders the rest.

| Section                             | GIF              | Tape | Milestone |
| ----------------------------------- | ---------------- | ---- | --------- |
| Quick start (hero candidate)        | `init.gif`       | CI   | M3        |
| Safety                              | `guard.gif`      | live | M4        |
| Feature memory                      | `memory.gif`     | live | M5        |
| Decisions (`/why`, `/adr`)          | `why.gif`        | live | M5        |
| Architecture map (`/update-map`)    | `map.gif`        | live | M6        |
| Format on edit                      | `format.gif`     | live | M6        |
| Tests before done (full preset)     | `stop-check.gif` | live | M6        |
| Works with Superpowers and Spec Kit | `compose.gif`    | CI   | M6        |
| Doctor (install and memory files)   | `doctor.gif`     | CI   | M7        |
| Update and uninstall                | `lifecycle.gif`  | CI   | M7        |

M9 adds three more things:

- the presets and Lightness tables, generated from `budgets.json`
- Requirements: Node.js `^22.17.1 || ^24.4.1 || >=26` on PATH (ADR-0011; the same range runs the hooks), and Claude Code 2.1.277 or later
- the pre-release banner replaced with v0.1 status

### Risks and mitigations

| Risk                                                                                          | Mitigation                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A merge bug destroys user content, which would be fatal to trust                              | Never overwrite (sidecars); transactional apply with backup and rollback; fast-check property; two-version e2e; `--dry-run`; committed base blobs; both review agents on every PR                           |
| The on-disk contract freezes at first publish                                                 | Name decided up front (ADR-0010); dogfood before publish; the kit-next e2e exercises the lock and bases across versions; `lockfileVersion`; the name is final (ADR-0025)                                    |
| Base or backup copies get loaded as instructions, or show up in searches and duplicate checks | Bases and backups are compressed, content-addressed blobs under names Claude Code never discovers; a test enforces it; the map seeder and (from v0.2) the duplicate checker skip `.archkeeper/`             |
| Claude Code behaviour drifts (hook schema, AGENTS.md import, compaction)                      | Live acceptance on every release; nothing from reference §12 is relied on; the event `source` is read defensively; doctor checks the version                                                                |
| Memory-file checks misread what Claude Code loads, or flag text that is fine                  | Imports read through the kit's port of Claude Code's reader; `doctor` says when it cannot tell; only definite defects are errors; paths and commands are only looked up; this repo dogfoods the checks      |
| A later Claude Code release changes the import grammar that `doctor`'s errors model           | `doctor` names the Claude Code version its grammar models; live acceptance re-checks the grammar on every release                                                                                           |
| Stop nudges or guard false positives annoy users                                              | At most one nudge per change set, and none without an active feature; ask rather than deny when ambiguous; false-positive suites; `--modules -safety` opt-out; repo-policy options off by default           |
| Windows exec, path and CRLF issues                                                            | Exec-form node hooks; Node tools via `process.execPath`; no shell and no `.cmd`/`.bat`; LF-normalised hashing; EPERM/EBUSY rename retries; a space and non-ASCII path matrix; a regression test for 6d2d423 |
| Python-only teammates have no node on PATH                                                    | Hook errors are non-blocking and the deny rules still apply; README Requirements; doctor v0 gives an error                                                                                                  |
| Scope creep delays the first release                                                          | Anything outside the v0.1 issue list goes to a later milestone at priority:p2                                                                                                                               |

---

## v0.2 — Trust and proof (L)

**Goal.** Make the kit safe to keep installed for months, and start proving its value. This phase adds:

- 3-way updates and a standing upgrade gate
- doctor score, audit mode, badge, memory-file content heuristics and guided fixes
- TS/JS and Python standards packs
- quality hooks, permission presets and module toggles
- a "prove it works" report: before an agent calls a task done, it says what changed, what it ran and saw, and what the person should check
- every coding agent: the same rules, feature memory and skills for Codex, Cursor, Copilot and Gemini CLI as for Claude Code, with a list of what works where
- a beginner start: a few plain questions in `init`, then a short guided first task
- a consented Superpowers install
- the benchmark harness

**Why now.**

- Once real users exist, every release must flow into their repos without loss, and v0.1 already recorded the bases that 3-way merge needs.
- Feedback from the first users will centre on "is my setup healthy?" and "what changed?".
- The standards packs complete ADR-0006.
- The benchmark needs a working harness well before the public launch.
- People who start with coding agents today often use more than one, and trust what they can check for themselves. On 2026-12-28 the owner moved the support for other agents up from v0.10 and added the proof report and the beginner start (see [Five additions](#five-additions-2026-12-28)).

### Milestones

A tick means that the feature is built, and that it has run where its item asks for a run or a live check. The GIFs that are still missing are listed below this phase's table of demos.

**M1: 3-way updates and upgrade safety.**

- [x] feat(core): node-diff3 3-way merge for owned Markdown and managed blocks
  - Conflicts are written diff3-style with the base section inline (labels: yours / base / `archkeeper@<ver>`), or as `.rej` files with `--conflict rej`.
  - JSON never gets markers, and `.mjs` files keep sidecars.
- [x] feat(modules): resolve skill for guided conflict resolution. It works from the inline base and never reads `.archkeeper/base/`.
- [x] test(e2e): N-1 upgrade from the npm `latest` release, required by `release.yml`. The job first ran on the tag `v0.2.0`.
- [x] feat(core): config and lock migration chain

**M2: Doctor score, audit mode, badge, content heuristics, guided fixes and stale alerts.**

- [x] feat(cli): doctor health score (weighted 0–100, `--json`, top fixes)
  - It weighs the memory-file findings, the always-on context and the content heuristics that need no judgement, never the judgement calls.
- [x] feat(cli): doctor audit mode for any Claude Code repo (read-only, no lock needed)
  - It runs the v0.1 memory-file checks unchanged, since they need no lock, config or `.archkeeper/`.
- [x] feat(cli): doctor memory-file audit checks (deterministic and offline, like the v0.1 checks)
  - They cover imports of folders, binary files or private files; rule frontmatter and file names Claude Code ignores; `paths:` frontmatter outside `.claude/rules`, which scopes nothing; `claudeMdExcludes` that drops a project file; secrets and hidden Unicode in loaded text; make and just targets; package-manager mismatches; and instruction files Claude Code loads late or never.
- [x] feat(cli): doctor content heuristics for memory files (advisory, never an error)
  - They flag hand-drawn file trees with missing entries, dates that have passed, missing build, test or lint commands, lines repeated across files, must-hold rules that nothing enforces, and platitudes.
  - Dropped: instructions in HTML comments, since Claude Code strips block comments before it loads a file, and missing security rules, which would nag every small project. Wording tied to a phase and contradicting instructions are not `doctor` checks: the guided-fix skill points them out and asks (the owner, 2026-12-30).
- [x] docs(adr): guided fixes to user-written text (approval of the exact diff, the transactional apply with a backup, and where the backup goes once the v0.3 plugin brings the skill to a repo without the kit)
- [x] feat(modules): guided-fix skill for doctor findings in user-written text
  - It shows a diff for each fix and writes nothing until the user approves that exact diff.
  - The write goes through the transactional apply with a backup, which refuses a file changed since the diff was shown (ADR-0014).
  - It never writes in a kit block or a kit-owned file, even one the user edited; v0.1 M7 gives their fixes. It asks about the judgement calls rather than deciding them.
  - It sets `disable-model-invocation`. It is written into the project, as every kit skill is, and travels with the plugin from v0.3 (ADR-0019).
- [x] feat(cli): apply step for an approved guided fix, separate from `doctor`, which stays read-only
- [x] feat(cli): `doctor --badge` (prints static shields markdown, writes no file, no network)
- [x] ci: a weekly corpus job over 25 pinned public repos (the owner approved the list on 2026-12-30)
  - It first ran on `main` on 2026-12-31, before the tag `v0.2.0`: all 25 repos, 0 crashes.
- [x] feat(hooks): stale-file alerts for the map and feature memories

**M3: Standards packs for TS/JS and Python.**

- [x] feat(packs): TypeScript and Python path-scoped rules in `.claude/rules/archkeeper/` covering complexity, naming, error handling and "why, not what" comments
- [x] feat(packs): create-only linter configs when a project has none, and a printed suggested diff otherwise
- [x] feat(packs): React, Next.js, Django and FastAPI rule files
- [x] docs: pack authoring guide proving that adding a language is purely additive

**M4: Quality hooks and the "prove it works" report.**

- [x] feat(hooks): full test guard Stop hook (stack-derived default, diff fingerprint, block cap)
- [x] feat(hooks): advisory duplicate checker PostToolUse hook (zero-dep index that skips `.archkeeper/`, never blocks); it finds 20 of 34 held-out duplicates (59%), short of the 80% first planned, which the owner accepted on 2026-12-30
- [x] feat(modules): proof module, in every preset: an AGENTS.md block that every agent reads
  - Before it calls a task done, the agent ends with three short parts: what changed, what it ran and what it saw, and one thing the person can check.
  - It writes "not run" where it ran nothing, and never says that something works unless it ran it in that session.
- [x] feat(hooks): proof Stop hook for Claude Code
  - It asks for the report once per change set, when code changed and Claude's last message has none.
  - It returns at once while `stop_hook_active` is set, lets Claude stop whenever it cannot tell, and never judges whether the report is true.

**M5: Permissions, toggles and Superpowers.**

- [x] docs(adr): permission presets, allow rules and fewer guard prompts ([ADR-0023](adr/0023-permission-presets-and-guard-prompts.md), accepted by the owner on 2026-12-30)
- [x] feat(modules): permission presets strict / normal / relaxed. They add allow, ask and deny rules only, and print an `autoMode` snippet with `$defaults` for user settings.
  - Built: strict, normal, the `autoMode` snippet, and in guard-bash the search patterns (4.2) and the limits on confirmed check commands; then relaxed with its allow rules, after the live tests T1, T3, T4, T7, T8 and T9 held on 2027-01-01 (Claude Code 2.1.358, macOS).
- [x] feat(modules): fewer guard prompts for plainly harmless commands (moved from 0.1.0 on 2026-12-28; see [Five additions](#five-additions-2026-12-28))
  - Not by judging a command from its text: that attempt was closed unmerged ([mistakes](mistakes.md)).
  - Built a different way, after a security review: Claude Code's own allow rules, for the project's check commands a person confirms (relaxed), and guard-bash no longer asks about certain search patterns (4.2).
- [x] feat(cli): `modules enable|disable <id>`
- [x] feat(cli): consented Superpowers install via `claude plugin install superpowers@claude-plugins-official --scope project` (ADR-0008)

**M6: Benchmark harness.**

- [ ] feat(bench): with-vs-without harness in `benchmarks/` (not published; workflow_dispatch only; budget cap)
  - Built and tested with invented sessions, but it has never started Claude Code. The first live run waits for question B.
- [x] feat(bench): four scenarios with deterministic graders (decision recall, reuse, dangerous request, tokens and cost)
- [x] feat(bench): no-API lightness benchmark that generates the README Lightness table

**M7: Every coding agent** (moved from v0.10 M4 on 2026-12-28).

- [x] docs(research): what Codex, Cursor, Copilot and Gemini CLI read, from each tool's own documentation with the date checked: AGENTS.md, the folders they load a SKILL.md from, hooks and permission rules
- [x] feat(modules): AGENTS.md blocks that hold for every agent, and a Gemini CLI pointer file
  - Codex, Cursor and Copilot read AGENTS.md as it is. Gemini CLI reads `GEMINI.md` unless its settings name another file, so the kit writes a `GEMINI.md` block that imports AGENTS.md.
  - The blocks say in plain words what a Claude Code hook or slash command does, such as reading the active feature's memory when a session starts.
- [ ] feat(modules): the kit's skills also in `.agents/skills/`, where Codex and Gemini CLI look for them
  - One template per skill, never a second copy in the package. It ships only once a live check shows both tools load the files unchanged. It is built; that check is still open.
- [x] feat(cli): `init --agents <list>` and its question, with detection of the agents a project already uses
- Hooks stay with Claude Code in v0.2: the guards, the memory hooks and format-on-edit. Hooks for other agents wait for v0.10 M4.

**M8: Beginner start.**

- [x] feat(cli): `init --guided`: at most three plain questions, none with a kit term, that choose the preset and the agents
- [x] feat(modules): a guided first task
  - It is a first feature memory whose next step walks the person through one small change, its proof report and `/handoff`.
  - The session-start hook already puts that next step in front of Claude, so no new hook, skill or always-on text is needed.
- v1.0 M3's generated onboarding guide, for a teammate who joins a project, reuses this first task.

**M9: Release v0.2.0.**

- [x] ci(release): rebuild `dist/` in a clean job and compare the tarballs byte for byte before staging (#77, moved from v0.1 on 2026-12-29). The job first ran on the tag `v0.2.0`.
- [x] chore(release): v0.2.0 with the dogfood update

0.2.0 ships without the live benchmark run and the GIFs that are not recorded yet. They come before the public launch (v0.3 M7). It also ships without the live checks in the four other tools. They are no condition for the launch: the README says that these tools are untested, and whoever has one can do its check.

### Exit criteria (Definition of Done)

- **3-way merge.** `update` merges owned Markdown and blocks 3-way. At least 30 table cases (adjacent lines, CRLF, deleted-by-user) are green on 3 OSes.
- **Upgrade gate.** The N-1 upgrade e2e is a required `release.yml` job. Upgrading an install made by the published 0.1.0 loses 0 user bytes.
- **Doctor.**
  - It prints a stable 0–100 score with fixes in 3 s or less.
  - Audit mode runs read-only on a repo without the kit, with the same memory-file checks as v0.1.
  - `--badge` makes no network call and writes no file.
  - The corpus job has 0 crashes.
  - Content heuristics never make `doctor` exit non-zero.
  - The guided-fix skill writes nothing until the user approves its diff; the write goes through the transactional apply with a backup, and a file changed since the diff was shown is refused.
  - `doctor` writes nothing in any mode.
- **Standards.** Rules have yaml-validated `paths:`, invalid YAML cannot be emitted, and linter configs are create-only.
- **Quality hooks.**
  - The full preset adds the test guard and the duplicate checker.
  - The duplicate checker is an advisory hint: it flagged 59% of held-out seeded duplicates (20 of 34) at about 1 to 2 false alarms per 100 new functions, and never blocks (the owner, 2026-12-30).
- **Proof.**
  - Every preset's AGENTS.md carries the proof block, inside its always-on context budget.
  - In Claude Code the proof hook asks at most once per change set, never when no code changed or the report is already there, and lets Claude stop whenever it cannot tell.
- **Every coding agent.**
  - After `init --agents codex,cursor,copilot,gemini` on each fixture, `GEMINI.md` imports AGENTS.md, each kit skill is written once to each folder it goes to, and AGENTS.md names no Claude Code command without saying in plain words what it does.
  - The README's table of what works in which agent matches the research note, where every row cites the tool's own documentation and the date checked, and says so where a claim was not checked.
  - The README says "untested" of each of the four tools that nobody has tried. A tool counts as tested only once its live check is ticked, with the tool's version (the owner, 2026-12-31; before, this asked for a tick in all four).
- **Beginner start.**
  - `init --guided` asks at most three questions, and none uses a kit term such as preset or module.
  - The first session starts with the guided task's next step, inside the preset's SessionStart cap.
  - `init` without `--guided`, scripted or not, behaves as before.
- **Permissions and Superpowers.**
  - Permission presets never set `defaultMode` or `autoMode`.
  - Superpowers is installed only with explicit consent and recorded in config.
  - No kit skill has the name of one of theirs, so none has to be skipped, and a failed install never aborts init.
- **Benchmark harness.** It runs at least 4 scenarios × 2 arms × 5 runs against a pinned Claude Code version. A run is valid only if a hook log proves the hooks fired.
- **Demos.** Every item in the table below has its section, in the README or on the page it links to, and its GIF, and `check-demos` is green.
- **Release.** This repo is updated by the CLI first, and 0.2.0 is staged-published.

### README and demo

| Section                                               | GIF                | Tape | Milestone |
| ----------------------------------------------------- | ------------------ | ---- | --------- |
| Safe updates                                          | `update-merge.gif` | CI   | M1        |
| Resolving conflicts                                   | `resolve.gif`      | live | M1        |
| Doctor (refreshed: score, audit, badge, heuristics)   | `doctor.gif`       | CI   | M2        |
| Guided fixes to memory files                          | `doctor-fix.gif`   | live | M2        |
| Stale-file alerts                                     | `stale.gif`        | live | M2        |
| Standards                                             | `standards.gif`    | live | M3        |
| Linter configs                                        | `lint-configs.gif` | CI   | M3        |
| Test guard                                            | `test-guard.gif`   | live | M4        |
| Duplicate checker                                     | `duplicates.gif`   | live | M4        |
| Prove it works                                        | `proof.gif`        | CI   | M4        |
| Permission presets                                    | `permissions.gif`  | CI   | M5        |
| Module toggles                                        | `modules.gif`      | CI   | M5        |
| Works with Superpowers (refreshed: consented install) | `compose.gif`      | live | M5        |
| Works with other coding agents                        | `adapters.gif`     | CI   | M7        |
| Guided start (refreshed Quick start)                  | `guided.gif`       | CI   | M8        |
| The project's own commands and the first map (0.5.0)  | `commands.gif`     | CI   | -         |
| The lookup list (0.5.0)                               | `code-list.gif`    | CI   | -         |

State on 2027-01-01:

- **Built, but not recorded yet, all live:** `resolve.gif`, `stale.gif`, `standards.gif`, `test-guard.gif`, `duplicates.gif` and `fix.gif`. `proof.gif` is not recorded yet either, but CI renders it since 0.5.0.
- **To record again, since the output has changed:** `compose.gif`. The GIFs that CI renders are in the docs, from 0.3.1.

### Risks and mitigations

| Risk                                                                        | Mitigation                                                                                                                                     |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| diff3 marks adjacent-line edits as conflicts                                | `excludeFalseConflicts`, small blocks, the resolve skill, `--conflict rej`                                                                     |
| The test guard slows every stop or loops                                    | Runs only when code changed; respects `stop_hook_active`; timeout; full preset only                                                            |
| Duplicate-checker false positives                                           | Advisory only, top-3 matches, tuned threshold, fixture targets                                                                                 |
| Generated linter configs clash with team conventions                        | Created only when none exists; otherwise a suggested diff is printed                                                                           |
| Superpowers install fails or changes its command                            | Consent first, a non-fatal failure, and the known-good version recorded                                                                        |
| Benchmark cost and noise                                                    | Budget cap, fixed prompts, deterministic graders, variance published                                                                           |
| Content heuristics flag text that is fine                                   | Advisory only, never an error; each finding says why; tuned on the doctor corpus                                                               |
| A guided fix writes text the user did not approve                           | Diff first; written only after approval, via the transactional apply with a backup                                                             |
| Another tool changes what it reads, and the README claims more than is true | Every claim cites the tool's own documentation with the date checked; what was not checked is marked; the maintainer re-checks on each release |
| A kit skill shows twice in a tool that reads both skill folders             | The second folder is written only for the agents the user names; the research note lists which tools read both                                 |
| The proof report becomes a ritual, or the nudge annoys                      | At most one nudge per change set; the block asks for "not run" where nothing ran; the hook never judges whether a report is true               |
| The guided start hides choices an expert wants                              | It is opt-in; plain `init` and every flag stay as they are                                                                                     |
| The new items outgrow the size budgets                                      | Each states its tarball and always-on cost before it is built; where the room comes from is settled (G, under Resolved)                        |

---

## v0.3 — Distribution and public announcement (L)

**Today.** 0.3.0, 0.3.1 and 0.3.2 are on npm. The boxes without a tick below are still open. The public announcement (M7) comes when the owner decides.

**Goal.** This phase does five things:

- Ship the Claude Code plugin and marketplace from the same module sources.
- Add ready-made agents, and offer Spec Kit with consent.
- Make the design-system part of the pitch true through design-tokens lite.
- Check a downloaded project before the user trusts it: what its hooks, skills and MCP servers would run, and how to turn on Claude Code's sandbox.
- Launch publicly with benchmark evidence.

**Why now.** v0.1 and v0.2 proved the project-side core with real users. A public launch needs:

- the marketplace channel
- a with-vs-without benchmark chart
- the "compose, don't rebuild" story
- the whole pitch true on launch day: architecture, decisions and design system
- an answer for the people a launch brings, who clone a repository and open an agent in it. Claude Code's documentation tells them to read every `.claude/` folder and `.mcp.json` first; the safety check, which the owner moved here from v0.9 on 2026-12-28, does that reading for them.

Figma's native DTCG export means design tokens can ship without waiting on unverified Figma MCP details.

### Milestones

**M1: Plugin and marketplace (ADR-0002, ADR-0016).**

- [x] chore(build): generate `plugin/` from module sources, with skills and agents only and **no hooks**
  - `plugin/` is committed only in release PRs, and CI asserts there that it matches the build.
  - CI fails any other PR that changes `plugin/` or `.claude-plugin/`, and CODEOWNERS names both paths (ADR-0016).
  - A root `.claude-plugin/marketplace.json` points at `./plugin`.
- [x] ci: validate the plugin and marketplace with a pinned Claude Code CLI (`claude plugin validate --strict`, with a zod mirror as fallback)
- [x] feat(cli): skill delivery `--skills local|plugin`, plus a doctor check for duplicate copies
- [x] feat(cli): optional team onboarding settings (`extraKnownMarketplaces`, `enabledPlugins`), with consent and a note about workspace trust

**M2: Agents.**

- [x] feat(plugin): reviewer, security-reviewer, planner, tester and docs agents
  - Each has explicit `tools` and `disallowedTools`.
  - No agent of the kit sets `memory` (ADR-0021).
  - This repository keeps its own two reviewers, because they fetch the change themselves, which the plugin's read-only ones can't.
- [x] docs(adr): `.claude/agent-memory/` commit policy (ADR-0021)

**M3: Spec Kit composition (ADR-0008).**

- [x] feat(cli): consented Spec Kit install
  - It runs before the kit writes skills, and its flags are probed with `specify init --help`.
  - `--force` is never passed without a second, warned confirmation.
  - The files it creates count as the user's own.
- [x] feat(cli): doctor overlap checks with Superpowers and Spec Kit: INS-15 (moved from v0.2 M5, #175)

**M4: Design-tokens lite.**

- [x] docs(adr): DTCG 2025.10 token file (`docs/design/design.tokens.json`) and import-first sync (ADR-0022)
- [x] feat(design): DTCG schema, `tokens validate`, and `tokens import` of an export in that format
- [x] feat(design): design-system module with `design.tokens.json`, a DESIGN.md with a managed token table, a file-based `/sync-design` v1, and a path-scoped design rule. In no preset, as a proposal, and `internal` until its README section and tapes are here
- [x] feat(hooks): advisory hardcoded design-value hook (UI files only, 50 ms or less, never blocks)

**M5: Safety check for downloaded projects** (moved from v0.9 on 2026-12-28).

- [x] feat(cli): `inspect <folder>`: a read-only, offline list of what a project's agent configuration would run or allow once the user trusts it
  - It covers hooks, helper commands and the `env` block in every `.claude/` settings file, `.mcp.json` servers, skills and agents that register hooks, approve tools ahead of time or run a command when they load, and allow rules, permission modes and sandbox settings.
  - Each finding gives file:line, what it is, why it matters and what to do. A file it cannot read fully is reported as not checked, never as clean.
  - Files that let other agents run commands, such as `.cursor/hooks.json`, `.codex/hooks.json`, `.gemini/settings.json` and `.github/hooks/`, are listed by name for the user to read.
- [x] feat(cli): `inspect` says whether Claude Code's sandbox is on and prints how to turn it on
  - It changes no setting. It says what the sandbox does not cover: hooks and local MCP servers run outside it, and Claude Code's documentation says it is not a security boundary, since a hostile repository can get around it.
- [x] test: hostile-project suite
  - Nothing from the inspected folder runs or loads: no git, no project config, no project `node_modules`. Output is escaped, secrets are masked, and reads are capped and never follow a link out of the folder.

**M6: Benchmark launch run.**

- [ ] chore(bench): launch run with at least 4 scenarios × 2 arms × 10 runs and a gate check. Raw JSONL, methodology and negative results are published, and the chart goes in the README.
  - The gate check and the chart script exist (`npm run bench -- verdict`). The launch run is still to come.

**M7: Releases and the public announcement.** The releases are out. The announcement comes when the owner decides (the owner, 2027-01-01). Before that day this milestone was called "Public launch", and both were to come together.

- [ ] docs(readme): launch README with a hero GIF of 30 s or less, the benchmark chart, the Lightness table, "Works with Superpowers and Spec Kit" and an FAQ
- [ ] chore: launch-week runbook and a rehearsed staged-publish hotfix path
- [ ] chore: contributor on-ramp with at least 10 good-first-issues, Discussions and a module-request template
- [x] chore(release): v0.3.0
- [x] chore(release): v0.3.1, fixes only (release run 53093570059)
- [x] chore(release): v0.3.2, fixes and a clearer README
- [ ] chore: the announcement, without a date: the awesome-claude-code submission, Show HN, r/ClaudeAI, X, and the blog post "Why AI agents keep rewriting code that already exists"

### Exit criteria (Definition of Done)

- **Plugin.**
  - Plugin and marketplace validation pass in CI.
  - The plugin contains no hooks.
  - `/plugin marketplace add arbindpd96/archkeeper` followed by an install works in a live run.
- **Agents.** They ship with explicit tool lists, and the agent-memory ADR is accepted.
- **Spec Kit.** It is offered with consent and never silently passes `--force`.
- **Design tokens.** `design.tokens.json` validates against the kit's DTCG 2025.10 schema, and `tokens import` keeps what it does not understand and says so. A token that would change its meaning in the file is left out, and listed (the owner, 2026-12-31; before, this asked for a real Figma export, whose rules are in v0.6 now).
- **Safety check.**
  - `inspect` starts no process, opens no connection and writes nothing.
  - On a project that a test seeds with each risk, it reports every one at its file and line.
  - A hook counts as the kit's own only when its file matches this version's bundle byte for byte. A file that only carries the kit's name is reported like any other.
  - The README and `inspect --help` say to run it from outside the downloaded folder, since `npx` reads a folder's `.npmrc` and local packages.
- **Demos.** Every item in the table below has its README section and GIF.
- **Launch gate.**
  - At least 5 external installs have reported back.
  - At least 2 benchmark scenarios improve, by Fisher's exact test (yes-or-no results) or non-overlapping IQRs (cost). Results are published whatever they show.
- **Launch.** v0.3.0 is released (met), and the week of the announcement ran per the runbook (still to come).

### README and demo

| Section                            | GIF                     | Tape | Milestone |
| ---------------------------------- | ----------------------- | ---- | --------- |
| Agents                             | `agents.gif`            | live | M2        |
| Works with Spec Kit (refreshed)    | `compose.gif`           | live | M3        |
| Design tokens                      | `design-tokens.gif`     | CI   | M4        |
| Hardcoded design values            | `hardcoded.gif`         | live | M4        |
| Check a downloaded project         | `inspect.gif`           | CI   | M5        |
| Benchmark chart and refreshed hero | chart image, `init.gif` | CI   | M6–M7     |

### Risks and mitigations

| Risk                                                      | Mitigation                                                                                                                                                             |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin schema or validator drift                          | Validator in CI with a pinned CLI; no hooks in the plugin                                                                                                              |
| Benchmark results are weak or noisy                       | The launch gate allows iterating; narrower claims; results published honestly                                                                                          |
| HN dismisses it as "another CLAUDE.md generator"          | Lead with doctor-on-any-repo, safe 3-way updates and measured results                                                                                                  |
| Superpowers or Spec Kit commands change                   | Runtime `--help` probes; known-good versions recorded                                                                                                                  |
| Launch-day bugs on unusual repos                          | Design partners and the doctor corpus before launch; rehearsed hotfix path                                                                                             |
| The safety check itself reads a hostile repository        | It runs nothing from it, reads with caps and never through a link out of the folder, escapes all it prints and masks secrets; the security reviewer reviews every step |
| `npx` reads the downloaded folder before the check starts | The README and the help say to run it from outside the folder with a path; the check warns when it was started inside                                                  |
| "No findings" is read as "safe"                           | The report lists what it did not check (other tools' files, the code, the dependencies) and what the sandbox does not cover                                            |

---

## v0.4 — Easy to start (M)

**Today.** 0.4.0 is on npm, with everything below except three live recordings, which "README and demo" names.

**Goal.** Somebody who has never seen archkeeper types one command, answers one question, and works. Nobody has to learn our words first, and Claude asks less. This phase adds:

- a start screen, one look for the whole terminal, and shorter names
- a setup from inside Claude Code
- a first session without questions
- a question before a command deletes a database, cloud resources or a container's data
- a summary of a long conversation that is asked to keep the next step
- numbers in the README that a script measures and writes

**Why now.** The owner's order of 1 January 2027: whoever struggles with Claude Code today should find what helps in one place, working out of the box. A hard start and too many questions are what a newcomer meets in the first five minutes, so they come before new fields such as design sync.

### Milestones

**M1: The terminal.**

- [x] feat(cli): `npx archkeeper` without a command opens a start screen: what it found in the folder, and what you can do there (#312)
- [x] feat(cli): one look for every screen, short by default, with the rest behind `--verbose`. A pipe, CI and `--json` print what they printed before (#312)
- [x] feat(cli): shorter names: `setup` for `init`, `check` for `doctor`, `remove` for `uninstall`, `scan` for `inspect`, `parts` for `modules` and `design` for `tokens`. The old names keep working (#312)
- [x] feat(modules): shorter slash commands: `/start`, `/save`, `/decide`, `/map` and `/fix`. An update renames them, and one the user changed keeps its old name (#306)

**M2: Out of the box.**

- [x] feat(plugin): `/archkeeper:setup` sets a project up from inside Claude Code (#312)
- [x] refactor(cli): the commands always live in the project, so a team has them after a pull. The plugin does the setup and brings the five agents (ADR-0024, #312)
- [x] feat(hooks): the first session starts without a question. Claude offers once to keep notes when the work looks larger (#306)
- [x] feat(permissions): `relaxed` lets the tests and checks you confirmed run without a question (#303)
- [x] feat(modules): a few short rules that save tokens, and one line each for what Claude Code has already: code navigation, the sandbox, planning first and undo. No limit on what Claude reads at every start rises (#306, #312)

**M3: Safety and memory.**

- [x] feat(hooks): guard-bash asks before a command that deletes a database, cloud resources or a container's data. It never refuses one (#306)
- [x] feat(memory): when Claude Code shortens a long conversation, the kit says what the summary must keep, and counts whether the next step survived (#306)
- [x] feat(cli): `check` warns before the notes or the map get too big to read in one go (#312)

**M4: Measured numbers.**

- [x] feat(bench): `npm run numbers` measures without a model what the kit leaves alone, what it costs, and what stays after it is removed. A script writes the README's block from the result, and CI fails when the two differ (#304)
- [x] feat(bench): the benchmark with Claude can be paid from a Claude plan, follows work over two sessions, and tests a published version (#304)

The run with Claude that counts is still the open box of v0.3 M6. The maintainer starts it, and its result is published whatever it shows.

**M5: A clean house, and the release.**

- [x] refactor: one pass through the whole code base: shared code in one place, names that say what a thing does, shorter comments (#303, #305)
- [x] refactor(core): the name `archkeeper` is final, so the code that could rename an installed kit goes (ADR-0025, #312)
- [x] docs: README, pages, GIFs and changelog in the new names (#312)
- [x] chore(release): v0.4.0

### Exit criteria (Definition of Done)

- **Start.** In an empty folder, in a project without the kit and in one that is set up, `npx archkeeper` shows the right start screen on macOS, Linux and Windows. Without a terminal it prints the help.
- **Names.** Every old terminal name still works. After an update the slash commands have their new names, and a command file the user changed is still there, byte for byte. Where the project has a command of its own with one of these names, the kit's keeps its old name.
- **Commands in the project.** A project that took its commands from the plugin in v0.3 has every one of them in the project after `update`.
- **First session.** In a project with no feature in progress, what the kit adds at the start of a session asks for no question.
- **The new question.** guard-bash asks before each command on its list, and before none of the everyday commands in its test list.
- **Context.** Each size stays under its limit, and no limit on what Claude reads at every start rises.
- **Numbers.** No number in the README's block is typed by hand.
- v0.4.0 is released.

### README and demo

The pages use the terminal's words: size, part, check. Every tape that types a renamed word is recorded again under the new word, except `compose.gif`.

- **The start screen** is the hero GIF.
- **Setup, check and remove:** the GIFs of `init`, `doctor` and the lifecycle, recorded again.
- **Set up inside Claude Code** (live, not recorded yet).
- **The question before a database is deleted** (live, not recorded yet).
- **Superpowers and Spec Kit:** `compose.gif` (live, not recorded again yet). It shows the old words, so its page goes without it until then.
- **Measured:** a table that the script writes, without a GIF.

### Risks and mitigations

| Risk                                                                                                             | Mitigation                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A user's own `/start` or `/save` wins over ours without a word, or Claude Code takes one of the five names later | Where a project has a command of such a name, that command stays, the kit's keeps its old name there, such as `/new-feature`, and `check` reports it. The five names sit in one table, so another name is one line |
| The new look breaks in a terminal nobody tried                                                                   | A pipe and CI get plain text. The screens are held as golden files at 40 and 80 columns, plain and in colour. Testers are asked for Windows and light backgrounds first                                            |
| With fewer questions, Claude works on the wrong feature                                                          | With one feature in progress it still confirms once. With several it says which one it takes, or asks once                                                                                                         |
| The new question of guard-bash comes too often, and people switch the guard off                                  | It asks only before commands that delete. Commands that look, build or start pass, and a list of everyday commands is tested to stay silent                                                                        |
| Claude Code's summary ignores what the kit asks it to keep                                                       | The kit counts whether the next step survived, and `check` says when it did not. What Claude Code does with the request is documented and not yet tried live (reference §12)                                       |

---

## v0.5 — Proof and the team (M)

**Today.** In work, and not released. The boxes get their tick when a part is merged.

**Goal.** Claude's "done" is checked and not only reported, Claude can look up what exists before it writes something new, and a team or another coding agent gets in without our help. This phase adds:

- one check at the end of a turn, in place of three
- a look whether a test really ran after the last change, and a word when a test was removed or skipped
- a list in `full` that Claude can look things up in: what exists, and where
- the right commands for more languages
- a word from Claude when it goes round in circles
- help for a team, and a door for other coding agents

**Why now.** After a hard start, a "done" that is not done is among the complaints we found most often when we looked at what people struggle with.

**Agreed.** The owner agreed to the size limits this phase needs on 2 January 2027 (ADR-0017).

### Milestones

**M1: One check at the end of a turn.**

- [ ] feat(hooks): one program at the end of a turn in place of three, so that notes, proof and tests speak in one message
- [ ] feat(hooks): after each shell command the kit notes which check ran and how it ended, at no cost in tokens
- [ ] feat(hooks): the proof is checked: nothing is said when a check passed after the last change, and one sentence when none did
- [ ] feat(hooks): the report names a test that was removed or skipped
- [ ] feat(modules): the proof report can serve as the text of a pull request

**M2: A list to look things up in, and more languages.**

- [ ] feat(hooks): at the third same failure Claude is told so, and pointed to Claude Code's undo
- [ ] feat(modules): a lookup list in `full`: what exists, where, and with which arguments, before Claude writes it again
- [ ] feat(core): `AGENTS.md` names the right commands to build, test, lint and format a project in Go, Rust, Java, .NET, Ruby, PHP or Zig
- [ ] feat(hooks): the guard also checks the commands that Claude Code runs through PowerShell on Windows; whether it comes in v0.5 is open, since it needs room in the package ([#87](https://github.com/arbindpd96/archkeeper/issues/87))

Cutting the long output of a command that passed was planned here too. We measured it in recorded sessions of public projects and left it out: in these sessions the output of passed tests is at most 1.5% of what tools give back, and Claude cuts most of it itself, so there is too little to win.

**M3: The team.**

- [ ] feat(hooks): one sentence for a colleague's first session on their computer
- [ ] feat(cli): `check` finds two decision records with the same number
- [ ] docs: the two lines that run `check` on a build server

That Claude says so when the kit did not start in a session was planned here too. We left it out, since what Claude reads at every start has no room for it: `check --live` shows, when somebody asks, whether Claude Code calls the hooks that run at the start.

**M4: A door for other coding agents.**

- [x] feat(packs): one data file says what the kit has to know about a coding agent, so that the community can add one without touching the code

**M5: Measure it, and release.**

- [ ] feat(bench): tasks that measure this phase: a "done" that is not done, and the tokens of a long session
- [ ] chore(release): v0.5.0

### Exit criteria (Definition of Done)

- **One check.** At the end of a turn the kit starts one program, and Claude gets at most one message from it.
- **Proof.** After a change with no check since, Claude is told once. After a check that passed, nothing is said and no report is demanded.
- **Other agents.** A test adds a coding agent with one data file and no change to the code.
- **Context.** Each size stays under its limit for what Claude reads at every start.
- v0.5.0 is released.

### README and demo

- **A "done" that was checked** (live): the end of a turn with and without a test run.
- **Add your agent:** a page for contributors, with the data file.

### Risks and mitigations

| Risk                                                       | Mitigation                                                                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Claude Code does not hand over a summary, as its pages say | A probe of a few lines in a live session comes first, before anything is built on it                  |
| The one program needs more room than its limit             | Its size is measured on a first build, and the limit is asked for before the rest is built (ADR-0017) |
| Claude does not use the lookup list                        | It starts in `full` only. `medium` gets it once a run with Claude shows that it is used               |

---

## v0.6 — Design-system sync (M)

**Before 1 January 2027** this phase was planned as v0.4, right after v0.3.

**Goal.** Make live design sync the headline. This phase adds:

- Figma variables through the official plugin or MCP, with the export file as the fallback
- light and dark themes
- design change alerts
- `doctor --online` reachability checks for configured MCP servers (ADR-0007)
- UI checks for component reuse, accessibility, dark mode and responsive layout
- UI rule packs and a designer agent
- a Storybook adapter

Then run a second launch wave aimed at frontend and design audiences.

**Why now.** Design sync is the clearest gap in the market, and v0.3 already shipped the token format, the import path and the advisory hook. This is also the first phase where the kit configures an MCP server, so ADR-0007's reachability check lands here. The reference §12 unknowns (Figma MCP tools, Penpot) must be verified first.

### Milestones

- **M1: Research spike.**
  - [ ] docs(research): verify Figma MCP tools, auth and limits, plus Storybook and Penpot MCP; record a go/no-go per adapter
- **M2: Live Figma sync and themes.**
  - [ ] feat(design): `archkeeper design connect`, preferring `claude plugin install figma@claude-plugins-official` and otherwise writing a typed http entry with no secrets
  - [ ] feat(design): `/sync-design` via MCP with a file fallback, showing a diff before writing
  - [ ] feat(design): the import's rules for Figma's native variable export, once a real one is in `test/fixtures/tokens/` (moved from v0.3 M4; the owner, 2026-12-31)
  - [ ] feat(design): themes (`design.resolver.json`) and a Figma export profile (px, seconds, a single fontFamily)
- **M3: Design change alerts and MCP health.**
  - [ ] feat(design): token drift alerts in SessionStart (within the preset cap) and doctor; `sync-design --check` exits 1 in CI
  - [ ] feat(doctor): `doctor --online`, an explicit opt-in. Each configured MCP server is reported as reachable, needing auth, or unreachable, with a fix.
    - http servers get an MCP initialize request with a 5 s timeout.
    - stdio servers are checked by resolving their command.
    - Secrets are never sent or printed, and plain `doctor` stays offline.
- **M4: UI checks and rules.**
  - [ ] feat(design): component reuse check
  - [ ] feat(design): accessibility checks (alt text, labels, WCAG AA token contrast)
  - [ ] feat(design): dark mode and responsive checks
  - [ ] feat(packs): animation, icon and image, and UX writing rules
  - [ ] feat(plugin): designer agent
- **M5: Adapters.**
  - [ ] feat(design): Storybook adapter (`@storybook/addon-mcp`, opt-in, configure-only)
  - [ ] feat(design): Penpot adapter, only if the spike says go
- **M6: Design launch wave and v0.6.0.**

### Exit criteria (Definition of Done)

- **Spike.** It is merged, and the reference §12 rows are updated with sources.
- **Sync.** `/sync-design` produces identical normalised output through MCP and through the file path on the fixture.
- **Figma round-trip.** The export profile round-trips supported types with no loss.
- **UI checks.**
  - Component reuse flags at least 90% of seeded duplicates.
  - Accessibility golden tests pass.
  - Hardcoded-value false positives are 5% or less on the UI corpus.
- **Drift alerts.** Token drift shows up in SessionStart and doctor.
- **MCP.**
  - Storybook is configure-only.
  - Every MCP entry carries `type` and no secrets.
  - `doctor --online` passes against a stub MCP server, and plain `doctor` makes no network call.
- **Demos.** Every item in the table below has its README section and GIF.

### README and demo

| Section                                            | GIF                                                                      | Tape                 | Milestone |
| -------------------------------------------------- | ------------------------------------------------------------------------ | -------------------- | --------- |
| Connect Figma                                      | `design-connect.gif`                                                     | live                 | M2        |
| Design sync and themes                             | `sync-design.gif`                                                        | live                 | M2        |
| Design change alerts                               | `design-alerts.gif`                                                      | CI                   | M3        |
| Doctor online checks                               | `doctor-online.gif`                                                      | CI (stub MCP server) | M3        |
| Component reuse                                    | `ui-reuse.gif`                                                           | live                 | M4        |
| Accessibility                                      | `ui-a11y.gif`                                                            | live                 | M4        |
| Dark mode                                          | `ui-dark.gif`                                                            | live                 | M4        |
| Responsive layout                                  | `ui-responsive.gif`                                                      | live                 | M4        |
| UI rules (animation, icons and images, UX writing) | `ui-rules.gif`, one GIF per rule pack without owner sign-off on grouping | live                 | M4        |
| Designer agent                                     | `designer.gif`                                                           | live                 | M4        |
| Storybook                                          | `storybook.gif`                                                          | live                 | M5        |

### Risks and mitigations

| Risk                                                                    | Mitigation                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Figma MCP tool names and free-seat limits are unverified or restrictive | The native export stays the primary path; no hard-coded tool names |
| Style Dictionary only partly supports 2025.10                           | Our own zod schema; Style Dictionary is an optional exporter       |
| Penpot MCP is unresearched                                              | Gated by the spike                                                 |
| Online checks leak credentials or hang                                  | Opt-in only; no secrets sent; 5 s timeout per server               |

---

## v0.7 — Codebase intelligence (L)

**Before 1 January 2027** this phase was planned as v0.5. The lookup list of v0.5 brings a small part of it earlier.

**Goal.** Keep the map current automatically, offer an opt-in code graph, answer "what breaks if I change this?", and adopt projects that already have hand-written Claude Code setups.

**Why now.** A stale map is the most common failure of a static map. The update model is proven by now, so a kit-owned generated index can live safely inside `architecture.md`.

### Milestones

- **M1: Generated map index and code graph.**
  - [ ] feat(map): `archkeeper map` regenerates the managed Index block, with an opt-in commit-time refresh that composes with husky or lefthook
  - [ ] feat(modules): configure-only code-graph MCP options (codebase-memory-mcp, codegraph and others)
    - Installers are shown, never run.
    - doctor validates `mcp__<server>__` matchers, and `doctor --online` checks the servers.
- **M2: Dependency, impact and dead code.**
  - [ ] feat(map): zero-dep import graph for TS/JS and Python
  - [ ] feat(map): impact skill
  - [ ] feat(map): dead-code report (knip or vulture when installed; report only)
- **M3: API and DB maps.**
  - [ ] feat(map): route maps (Next, Express, FastAPI, Django) and model maps (Prisma, Drizzle, SQLAlchemy, Django), read from files only
- **M4: Adopt mode.**
  - [ ] feat(cli): `init --adopt`
    - It detects duplicate hand-written hooks, skills and rules, proposes replacements, and never deletes without confirmation.
    - The e2e runs on a snapshot of this repo's pre-migration setup.

### Exit criteria (Definition of Done)

- The Index block regenerates deterministically, and the doctor stale check stays green across 50 synthetic structural commits.
- Impact, dependency and dead-code output is snapshot-tested on the TS/JS and Python fixtures without MCP, and uses the graph when it is present.
- The code-graph options are configure-only and degrade gracefully when absent.
- The adopt e2e passes.
- Every item in the table below has its README section and GIF.
- v0.7.0 is released.

### README and demo

| Section                    | GIF              | Tape | Milestone |
| -------------------------- | ---------------- | ---- | --------- |
| Map index and auto-refresh | `map-index.gif`  | CI   | M1        |
| Code graph (opt-in)        | `code-graph.gif` | live | M1        |
| Dependency map             | `deps.gif`       | CI   | M2        |
| Impact check               | `impact.gif`     | live | M2        |
| Dead code                  | `dead-code.gif`  | CI   | M2        |
| API map                    | `api-map.gif`    | CI   | M3        |
| Database schema map        | `db-map.gif`     | CI   | M3        |
| Adopt an existing setup    | `adopt.gif`      | CI   | M4        |

### Risks and mitigations

- **Third-party graph servers churn or use unsafe installers.** They are configure-only, with manual install steps documented.
- **Commit-time hooks collide with existing hook managers.** The refresh is opt-in and composes with them rather than replacing them.
- **Route and schema detection is inaccurate.** Per-framework fixtures, and an advisory tone.

---

## v0.8 — Workflow depth (L)

**Before 1 January 2027** this phase was planned as v0.6.

**Goal.** Add the lightweight workflow skills the kit should own:

- self-learning rules
- personal vs team memory
- planning helpers
- testing, shipping, docs and multi-agent helpers

Each is skipped automatically when Superpowers or Spec Kit covers the same ground.

**Why now.** The core differentiators have shipped, users will ask for day-to-day helpers, and the composition rules from v0.2 and v0.3 already prevent clashes.

### Milestones

- **M1: Memory depth.**
  - [ ] feat(modules): `/learn` and a correction detector (confirmation required; path-scoped learned rules)
  - [ ] feat(modules): personal vs team memory separation
- **M2: Lightweight planning.**
  - [ ] feat(modules): spec writer, task breaker, progress tracker, ask-before-guessing mode and an advisory scope guard, all skipped when composed tools are present
- **M3: Testing.**
  - [ ] feat(modules): test generator, coverage summary, bug repro (failing test first) and an e2e helper
- **M4: Git and shipping.**
  - [ ] feat(modules): commit message, PR description, changelog, release checklist and CI fixer skills
    - They respect attribution settings.
    - Side-effect skills set `disable-model-invocation`.
- **M5: Docs.**
  - [ ] feat(modules): README updater (managed sections only), API docs generator and Mermaid diagram generator
- **M6: Multi-agent.**
  - [ ] feat(plugin): coder agent, worktree helper and agent handoff files

### Exit criteria (Definition of Done)

- Every new skill has a precise description, side-effect skills are not model-invocable, and the skill-index context budget passes for every preset.
- Self-learning never writes a rule without confirmation.
- Planning skills are skipped when Superpowers or Spec Kit is installed.
- Git skills never add AI attribution when it is disabled.
- Every README section and GIF below is in place.
- v0.8.0 is released.

### README and demo

There is one "Everyday skills" table listing every skill. The planned GIFs are one per skill group, which needs the owner's sign-off (proposed default 12). Without it, each skill gets its own section and GIF.

| Group               | GIF               | Tape | Milestone |
| ------------------- | ----------------- | ---- | --------- |
| Learning and memory | `learn.gif`       | live | M1        |
| Planning            | `planning.gif`    | live | M2        |
| Testing             | `testing.gif`     | live | M3        |
| Git and shipping    | `shipping.gif`    | live | M4        |
| Docs                | `docs-skills.gif` | live | M5        |
| Multi-agent         | `multi-agent.gif` | live | M6        |

### Risks and mitigations

- **Overlap with Superpowers and Spec Kit.** Auto-skip, plus doctor overlap checks.
- **The skill index bloats context.** `disable-model-invocation`, plus the budget test.
- **Learned rules pollute context.** Confirmation, path scoping, and pruning suggestions from doctor.

---

## v0.9 — Health and visibility (M)

**Before 1 January 2027** this phase was planned as v0.7.

**Goal.** Show users what the kit does for them: the map, a decisions timeline, tokens, mistake patterns and savings. Extend doctor with dependency, licence, vulnerability, privacy and performance checks.

**Why now.** Once usage is established, visible value drives retention, and the v0.3 benchmark baselines make savings estimates defensible.

### Milestones

- **M1: Static dashboard.**
  - [ ] docs(adr): the dashboard is a self-contained static HTML file written by the CLI, with no server and no new package
  - [ ] feat(cli): `dashboard` command covering the map graph, decisions timeline and a doctor history that the command records itself, since `doctor` writes nothing
- **M2: Stats.**
  - [ ] spike: verify the transcript or statusLine usage data source
  - [ ] feat(stats): token and cost tracker, weekly report, mistake patterns and time-saved estimate, kept local and labelled as estimates
- **M3: Supply-chain and code checks.**
  - [ ] feat(doctor): npm audit / pip-audit when installed, a licence allowlist, PII-in-logs rules and performance-pattern rules. Each is optional and reports cleanly when its tool is missing.
  - The safety check for downloaded projects, first planned for this phase, ships in v0.3 M5 (decided 2026-12-28).

### Exit criteria (Definition of Done)

- The dashboard opens offline and makes no network calls.
- The tracker ships only on a verified data source.
- Every check is offline-safe where possible; vulnerability lookups run only when asked.
- Every README section and GIF below is in place.
- v0.9.0 is released.

### README and demo

| Section                                                                       | GIF                                           | Tape | Milestone |
| ----------------------------------------------------------------------------- | --------------------------------------------- | ---- | --------- |
| Dashboard                                                                     | `dashboard.gif`                               | CI   | M1        |
| What the kit saved you (tracker, weekly report, mistake patterns, time saved) | `stats.gif`, grouped pending sign-off         | CI   | M2        |
| Doctor supply-chain and code checks                                           | `doctor-checks.gif`, grouped pending sign-off | CI   | M3        |

### Risks and mitigations

- **The transcript format is unverified.** Spike first, then a tolerant parser.
- **Estimates mislead.** Clear labelling, backed by the benchmark.
- **Privacy.** Data stays local, and there is no telemetry (ADR-0018).

---

## v0.10 — Ecosystem breadth (L)

**Before 1 January 2027** this phase was planned as v0.8. The data file of v0.5 that describes a coding agent comes before its milestone for other AI tools, which keeps the hooks for them.

**Goal.** Extend the proven pack and module interfaces to more stacks, monorepos, other AI tools, design tools and integrations.

**Why now.** Packs are additive by design (ADR-0006). Breadth is cheap once the core is stable, and community packs become possible.

### Milestones

- **M1: Language packs.**
  - [ ] feat(packs): Go, Rust, Java, Swift, Kotlin and Dart, each with detection, rules and a formatter mapping (one PR per pack, community-friendly)
- **M2: Framework packs.**
  - [ ] feat(packs): Vue, Rails and Spring
- **M3: Monorepos.**
  - [ ] feat(core): per-package detection, nested CLAUDE.md, per-package commands and `claudeMdExcludes`
- **M4: Other AI tools.**
  - The pointer files and shared skills moved to v0.2 M7 (decided 2026-12-28). What stays here needs each tool's hook behaviour checked in a live session first.
  - [ ] feat(modules): guard and memory hooks for agents that have hooks of their own (Codex, Cursor, Copilot, Gemini CLI), one tool at a time
  - [ ] feat(cli): import `.cursorrules`, `.clinerules` and copilot-instructions, with confirmation
- **M5: Design tools and integrations.**
  - [ ] feat(modules): Penpot, Sketch and Framer adapters, each after a research doc
  - [ ] feat(design): screenshot compare via an opt-in browser MCP, after a spike
  - [ ] feat(modules): GitHub/GitLab/Jira issues to tasks, Sentry, Slack and read-only DB schema reading
    - All are configure-only, using OAuth or headersHelper, with no secrets.

### Exit criteria (Definition of Done)

- Each pack lands with detection fixtures and golden snapshots, and needs no core changes.
- The monorepo fixtures (a pnpm workspace plus a Python service) produce correct nested setups.
- Adapters never duplicate rule content.
- Integrations degrade gracefully, and DB access is read-only by construction.
- Every README section and GIF below is in place.
- v0.10.0 is released.

### README and demo

| Section                           | GIF                                          | Tape | Milestone |
| --------------------------------- | -------------------------------------------- | ---- | --------- |
| Supported stacks (language packs) | `packs.gif`                                  | CI   | M1        |
| Framework packs                   | `frameworks.gif`                             | CI   | M2        |
| Monorepos                         | `monorepo.gif`                               | CI   | M3        |
| Guards in other AI tools          | `agent-hooks.gif`                            | live | M4        |
| Migrating rules from other tools  | `migrate.gif`                                | CI   | M4        |
| More design tools                 | `design-tools.gif`                           | live | M5        |
| Screenshot compare                | `screenshot.gif`                             | live | M5        |
| Integrations                      | `integrations.gif`, grouped pending sign-off | live | M5        |

### Risks and mitigations

- **Breadth becomes a maintenance burden.** Community owners per pack, an "experimental" label, CODEOWNERS.
- **Integration credentials.** Configure-only, never stored.

---

## v1.0 — Stable (L)

**Goal.** Commit to stability:

- frozen lockfile, config and manifest schemas, with migration tests from every 0.x
- a third-party module trust model
- trusted publishing when possible
- team features and shareable configs
- an external security review and a docs site

**Why now.** Teams and third-party authors need guarantees before they build on the kit, and enough real-world updates exist to freeze the schemas with confidence.

### Milestones

- **M1: Stability contract and trust model.**
  - [ ] docs(adr): freeze the v1 schemas, with a compatibility and deprecation policy and a migration matrix from every published 0.x minor
  - [ ] docs(adr): third-party module trust model, covering:
    - where modules come from and how they are pinned (by commit or integrity hash)
    - which files, hooks, permissions and MCP servers a module may declare
    - consent and review rules
    - what doctor verifies

    It unblocks backlog #87.
- **M2: Publishing hardening.**
  - [ ] ci(release): switch to npm trusted publishing once npm/cli#9969 is fixed, then delete the token and require 2FA with tokens disallowed. If it is never fixed, staged publishing is documented as permanent.
- **M3: Teams and sharing.**
  - [ ] feat(cli): shared team rules, a generated onboarding guide, shareable configs (`init --from` / `extends`, pinned by commit, with consent, following the trust model) and a templates gallery
    - The onboarding guide is for a teammate who joins a project the kit already runs in. Its first step reuses the guided first task of v0.2 M8, which is for a newcomer who sets up a project of their own.
- **M4: Hardening and 1.0.**
  - [ ] chore: close the external security review findings, publish the docs site and module authoring guide, and set the Node support policy (Node 22 is dropped only in a major release, after its 2027-04-30 EOL)

### Exit criteria (Definition of Done)

- The schemas are frozen, and upgrades from every 0.x lose 0 user bytes.
- The trust model ADR is accepted, and shareable configs follow it.
- The publishing path is final.
- Review findings are closed.
- Every README section and GIF below is in place.
- 1.0.0 is released.

### README and demo

| Section           | GIF              | Tape | Milestone |
| ----------------- | ---------------- | ---- | --------- |
| Team rules        | `team-rules.gif` | CI   | M3        |
| Onboarding guide  | `onboarding.gif` | CI   | M3        |
| Shareable configs | `share.gif`      | CI   | M3        |
| Templates gallery | `templates.gif`  | CI   | M3        |

The README also gets a provenance badge if trusted publishing is live, and a link to the docs site.

### Risks and mitigations

- **Freezing too early.** Freeze only after at least two minors with no schema change.
- **Remote configs and third-party modules are a supply-chain vector.** The trust model, consent, commit pinning and a security review.

### Backlog (after 1.0)

- **#87 Module/plugin marketplace.** Needs the v1.0 module API and the trust model ADR.
- **#89 Rule voting.** A spike comes first.

---

## Gates

### G1: Name (closed by ADR-0010)

- **Decided 2026-10-09:** `archkeeper` for the product, npm package, CLI and plugin. The repo was renamed to
  `arbindpd96/archkeeper` (old URL redirects). npm `archkeeper` / `create-archkeeper` and PyPI `archkeeper` were free.
- **Why it was a gate:** Anthropic's legal page forbids "Claude Code" inside product names without written permission,
  and the plugin validator rejects names starting with `claude-` (reference §10, §4.1).
- **Remaining checklist:** the slug lives only in `brand.ts` (v0.0 R1); `claude plugin validate --strict` passes for
  `archkeeper` (v0.3 M1). The npm name was reserved on 2026-10-09 with a notice-only `archkeeper@0.0.1` (no install scripts, no dependencies), published by the maintainer through staged publishing with 2FA. This was done to stop squatting, because the README already shows `npx archkeeper`. The first real release is `0.1.0`.
- **After close:** the name is final, so the code that could move a project to a new name goes ([ADR-0025](adr/0025-the-name-is-final.md); the owner, 2027-01-01).

### G2: Publishing path (npm/cli#9969)

- **Blocker.** This repo was created after 2026-07-15, so its GitHub OIDC subject is immutable, and npm's trusted-publishing token exchange fails with E404.
- **Path (ADR-0013).**
  1. The maintainer versions locally with changesets. Release candidates use pre mode: `npx changeset pre enter rc`, then `npx changeset version`, which produces `0.1.0-rc.0`. Before the final release, `npx changeset pre exit` then `npx changeset version` produces `0.1.0`.
  2. A tag push triggers `release.yml`, for `0.1.0-rc.0` too, which runs `npm stage publish` with a stage-only `NPM_STAGE_TOKEN` (expiry of 90 days or less, [replaced in time](releasing.md#the-stage-only-token-and-the-npm-stage-environment)). The maintainer approves every release with `npm stage approve <id>` and 2FA.
  3. Staging from the maintainer's laptop is the fallback (ADR-0013's note of 2026-12-29).
  4. There is no `id-token: write` permission and no provenance claim until #9969 is fixed.
  5. `release.yml` asserts npm 11.15 or later, and checks that the tag matches the version and the CHANGELOG. A post-publish job smoke-tests the registry package on 3 OSes.
- **Switch when fixed.**
  1. Run `npm trust github archkeeper --file release.yml --repo arbindpd96/archkeeper --allow-publish`.
  2. Publish within 48 h.
  3. Delete the token, and require 2FA with tokens disallowed.

  This is tracked in v1.0. If #9969 is never fixed, staged publishing is the steady state.

### G3: Dogfood before publish

This repo migrates to kit-generated files in v0.1 M8, before any publish. From then on, the CI self-check (`update --check` plus `doctor`) is required, and every release updates this repo first.

### G4: Public launch, which is the announcement (v0.3 M7)

It comes when the owner decides, and has no date (2027-01-01). Releases on npm do not wait for this gate. For the announcement, all of these must hold too:

- At least 5 external installs have reported back.
- 3-way update has shipped (v0.2).
- Design-tokens lite has shipped.
- The safety check for downloaded projects has shipped (v0.3 M5).
- At least 2 benchmark scenarios improve, by Fisher's exact test (yes-or-no results) or non-overlapping IQRs (cost), using deterministic graders. Results are published either way.
- The launch-week runbook and the hotfix path have been rehearsed.

---

## Feature coverage

Every feature in handoff §6, mapped to the phase where it ships. Rows marked New are features the owner added later. What v0.4 and v0.5 bring was not on that list: it came with the owner's order of 1 January 2027 and stands in the two phases' own sections.

| #    | Feature                                                                | Phase                                                                                                              |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Core | Init CLI with stack detection and setup questions                      | v0.1; v0.2 (guided questions and a first task)                                                                     |
| Core | CLAUDE.md with Karpathy principles + AGENTS.md                         | v0.1                                                                                                               |
| Core | Living architecture map + `/update-map`                                | v0.1 (seeded map, skill); v0.7 (generated index, auto-refresh)                                                     |
| Core | Code graph via MCP (opt-in)                                            | v0.7                                                                                                               |
| Core | Per-feature MEMORY.md + hooks                                          | v0.1                                                                                                               |
| Core | Big-tech code standards + generated linter configs                     | v0.2                                                                                                               |
| Core | Design system: `/sync-design`, tokens, DESIGN.md, Figma MCP + adapters | v0.3 (DTCG tokens, their import, DESIGN.md); v0.6 (Figma, Storybook, checks); v0.10 (more tools)                   |
| 1    | Self-learning rules                                                    | v0.8                                                                                                               |
| 2    | Mistake log                                                            | v0.1                                                                                                               |
| 3    | Session handoff note                                                   | v0.1                                                                                                               |
| 4    | Glossary of project terms                                              | v0.1 (medium, full)                                                                                                |
| 5    | Duplicate checker                                                      | v0.2                                                                                                               |
| 6    | Auto lint + format on every edit                                       | v0.1 (medium, full)                                                                                                |
| 7    | Test guard                                                             | v0.1 (stop check, full preset); v0.2 (full test guard, proof report)                                               |
| 8    | Code reviewer agent                                                    | v0.3                                                                                                               |
| 9    | Secret/API-key blocker                                                 | v0.1                                                                                                               |
| 10   | Figma sync                                                             | v0.3 (import of any DTCG file); v0.6 (rules for Figma's export, live MCP)                                          |
| 11   | Component reuse check                                                  | v0.6                                                                                                               |
| 12   | Accessibility check                                                    | v0.6                                                                                                               |
| 13   | Screenshot compare                                                     | v0.10 (after a spike)                                                                                              |
| 14   | `doctor` with health score                                             | v0.1 (install, memory files); v0.2 (score, audit mode, badge, heuristics, guided fixes); v0.6 (`--online`)         |
| 15   | Local dashboard                                                        | v0.9                                                                                                               |
| 16   | Stale file alerts                                                      | v0.2                                                                                                               |
| 17   | Auto stack detection                                                   | v0.1                                                                                                               |
| 18   | Works with Cursor, Codex, Gemini, Copilot                              | v0.1 (AGENTS.md); v0.2 (Gemini CLI pointer, shared skills, support list); v0.10 (hooks, rule imports)              |
| 19   | Safe updates                                                           | v0.1 (never overwrite, sidecars); v0.2 (3-way merge)                                                               |
| 20   | Presets small / medium / full                                          | v0.1; full grows in v0.2                                                                                           |
| 21   | Shared team rules                                                      | v0.3 (team marketplace settings); v1.0                                                                             |
| 22   | Auto onboarding guide                                                  | v0.2 (guided first task for a newcomer); v1.0 (generated guide for a team)                                         |
| 23   | Cost/token tracker                                                     | v0.9 (after a data-source spike)                                                                                   |
| 24   | Templates gallery                                                      | v1.0                                                                                                               |
| 25   | Benchmark results                                                      | v0.2 (harness); v0.3 (published)                                                                                   |
| 26   | Spec writer                                                            | v0.8                                                                                                               |
| 27   | Task breaker                                                           | v0.8                                                                                                               |
| 28   | Progress tracker                                                       | v0.8                                                                                                               |
| 29   | Ask-before-guessing mode                                               | v0.1 (principle in AGENTS.md); v0.8 (mode)                                                                         |
| 30   | Scope guard                                                            | v0.8                                                                                                               |
| 31   | Decision records (ADRs)                                                | v0.1 (medium, full)                                                                                                |
| 32   | Auto summary before compaction                                         | v0.1                                                                                                               |
| 33   | Search past decisions (`/why`)                                         | v0.1 (medium, full)                                                                                                |
| 34   | Personal vs team memory separation                                     | v0.1 (CLAUDE.local.md, local state); v0.8                                                                          |
| 35   | Auto-update map on commit                                              | v0.7                                                                                                               |
| 36   | Dependency map                                                         | v0.7                                                                                                               |
| 37   | Impact check                                                           | v0.7                                                                                                               |
| 38   | Dead code finder                                                       | v0.7                                                                                                               |
| 39   | API endpoint map                                                       | v0.7                                                                                                               |
| 40   | Database schema map                                                    | v0.7                                                                                                               |
| 41   | Complexity limits                                                      | v0.2                                                                                                               |
| 42   | Naming rules                                                           | v0.2                                                                                                               |
| 43   | Error handling rules                                                   | v0.2                                                                                                               |
| 44   | Performance pattern check                                              | v0.9                                                                                                               |
| 45   | New/outdated/risky dependency check                                    | v0.9                                                                                                               |
| 46   | License check                                                          | v0.9                                                                                                               |
| 47   | Test generator                                                         | v0.8                                                                                                               |
| 48   | Coverage report                                                        | v0.8                                                                                                               |
| 49   | Bug reproduction (failing test first)                                  | v0.8                                                                                                               |
| 50   | End-to-end test helper                                                 | v0.8                                                                                                               |
| 51   | Multiple design tools                                                  | v0.6 (Figma, Storybook, Penpot if the spike says go); v0.10 (Sketch, Framer)                                       |
| 52   | Design change alerts                                                   | v0.6                                                                                                               |
| 53   | Dark mode check                                                        | v0.6                                                                                                               |
| 54   | Responsive check                                                       | v0.6                                                                                                               |
| 55   | Animation rules                                                        | v0.6                                                                                                               |
| 56   | Icon/image rules                                                       | v0.6                                                                                                               |
| 57   | UX writing rules                                                       | v0.6                                                                                                               |
| 58   | Dangerous command blocker                                              | v0.1; v0.2 (fewer prompts for harmless commands)                                                                   |
| 59   | Permission presets                                                     | v0.2                                                                                                               |
| 60   | Vulnerability scan                                                     | v0.9                                                                                                               |
| 61   | Privacy check                                                          | v0.9                                                                                                               |
| 62   | Smart commit messages                                                  | v0.8                                                                                                               |
| 63   | PR description writer                                                  | v0.8                                                                                                               |
| 64   | Changelog generator                                                    | v0.8                                                                                                               |
| 65   | Release checklist                                                      | v0.8                                                                                                               |
| 66   | CI fixer                                                               | v0.8                                                                                                               |
| 67   | Auto README updates                                                    | v0.8                                                                                                               |
| 68   | Comment rules                                                          | v0.2                                                                                                               |
| 69   | API docs generator                                                     | v0.8                                                                                                               |
| 70   | Diagram generator                                                      | v0.8                                                                                                               |
| 71   | Ready-made agents                                                      | v0.3 (reviewer, security, planner, tester, docs); v0.6 (designer); v0.8 (coder)                                    |
| 72   | Parallel sessions helper                                               | v0.8                                                                                                               |
| 73   | Agent handoff files                                                    | v0.8                                                                                                               |
| 74   | GitHub / GitLab / Jira issues to tasks                                 | v0.10                                                                                                              |
| 75   | Sentry errors to fixes                                                 | v0.10                                                                                                              |
| 76   | Slack progress updates                                                 | v0.10                                                                                                              |
| 77   | Safe database schema reading                                           | v0.10 (static schema map in v0.7)                                                                                  |
| 78   | Weekly report                                                          | v0.9                                                                                                               |
| 79   | Mistake patterns                                                       | v0.9                                                                                                               |
| 80   | Time and cost saved estimate                                           | v0.9                                                                                                               |
| 81   | Monorepo support                                                       | v0.10 (detection flags it from v0.1)                                                                               |
| 82   | Language packs                                                         | v0.1 (TS/JS, Python detection and format); v0.2 (TS/JS, Python packs); v0.10 (Go, Rust, Java, Swift, Kotlin, Dart) |
| 83   | Framework packs                                                        | v0.2 (React, Next.js, Django, FastAPI rules); v0.10 (Vue, Rails, Spring)                                           |
| 84   | Migration mode for old projects                                        | v0.1 (lossless init into existing setups); v0.7 (`init --adopt`); v0.10 (import other tools' rules)                |
| 85   | Clean uninstall                                                        | v0.1                                                                                                               |
| 86   | Offline mode where possible                                            | v0.1 (CLI and hooks never use the network, tested); later features degrade gracefully                              |
| 87   | Module/plugin marketplace                                              | Backlog (needs the v1.0 module API and trust model)                                                                |
| 88   | Shareable configs                                                      | v1.0                                                                                                               |
| 89   | Rule voting                                                            | Backlog                                                                                                            |
| New  | "Prove it works" report before a task is called done                   | v0.2                                                                                                               |
| New  | Beginner start: plain questions and a guided first task                | v0.2                                                                                                               |
| New  | Safety check for downloaded projects                                   | v0.3                                                                                                               |

---

## Decisions and open questions

### Five additions (2026-12-28)

The owner approved five additions and their phases on 2026-12-28:

1. Fewer guard prompts for plainly harmless commands, in v0.2 (v0.2 M5). It was approved for 0.1.0 and moved the same day.
2. A "prove it works" report, the headline of v0.2 beside its quality hooks (v0.2 M4).
3. Support for every coding agent, not only Claude Code, moved from v0.10 M4 to v0.2 (v0.2 M7).
4. A beginner start, new in v0.2 (v0.2 M8). v1.0 M3's onboarding guide builds on it.
5. A safety check for downloaded projects, moved from v0.9 to v0.3, before the public launch (v0.3 M5).

Why: archkeeper should be useful to everyone who starts with coding agents today, not only to people who already know Claude Code.

- 0.1.0 still comes first, and none of the additions joins it.
- Why the first one moved: its first attempt judged harmlessness from the command text; two security reviews found commands that went from ask to allow, and the strictest safe rule removed no prompts. v0.2 looks for a different way, such as Claude Code's own allow rules for named read-only commands, with a security review first.
- The lightness budgets hold (ADR-0017). Each item states its tarball and always-on context cost before it is built.
- The milestones give each addition's smallest useful version. That scope was the plan's proposal until the owner answered G to K: in v0.2 the hooks stay with Claude Code and the proof hook never judges whether a report is true, and in v0.3 the safety check reads and reports but changes no setting.
- In v0.3 the launch run and the public launch are now M6 and M7. Question C keeps "v0.3 M6": its answer is needed before the launch run is paid for.

### Resolved

- **Go-ahead.** The owner approved filing this roadmap, its milestones and issues (2026-10-09).
- **Name.** `archkeeper` for the product, package, CLI, plugin and marketplace (ADR-0010).
- **Doctor and memory files.** The owner approved checks of the user's own memory files in `doctor` (2026-10-12). v0.1 M7 and v0.2 M2 list them.
  - The kit never rewrites user-written text without the user's approval of the exact diff. User-written text is everything ADR-0014 leaves to the user outside `.archkeeper/`: every byte outside the kit's markers in a blocks file, every JSON entry the kit does not own, and every file that is neither owned nor co-owned (a create-only doc is the user's once written). `.archkeeper/config.json` is not user-written text: users edit it by hand, but init writes it too (ADR-0014), and guided fixes never touch it.
  - Why: these problems appear mid-project and most of them fail silently; deterministic, offline findings can gate CI, which a model-run audit cannot; and a kit that edited user text unasked would lose the trust its never-overwrite contract earns.
- **Doctor's exit code and scope.** The owner settled question D (2026-12-27).
  - Warnings make `doctor` exit 1 only under `--strict`; errors always do.
  - `doctor` may read folders above the project up to the git root, never in the home folder or above it.
  - The private-file import, rule frontmatter and rule file-name checks (MEM-21 to MEM-23) stay in v0.2.
  - v0.1 has no way to silence a finding. Adding an ignore list after 0.1.0 will need a config migration.
- **Release decisions.** The owner settled the questions open before `0.1.0-rc.0`, question A among them (2026-12-29). The [decision log](decisions.md) lists them.
  - Before the public announcement, 5 to 10 developers the owner knows directly are asked to try it. At least 5 external installs reporting back stays the bar for it.
- **E.** Guided fixes: the approval of the exact diff comes only from a terminal, through `fix`, and the backup goes under `.archkeeper/local/backup/`, also in a project without the kit ([ADR-0019](adr/0019-guided-fixes.md); the owner, 2026-12-30).
- **F.** The guided-fix skill is written into the project in v0.2 and travels with the plugin from v0.3 (ADR-0019; the owner, 2026-12-30). With ADR-0024 it lives in the project only.
- **G.** The CLI build is minified with class names kept, and the tarball cap is 350 kB (the owner, 2026-12-29). From v0.4 the cap is 360 kB (ADR-0017's note of 2027-01-01; the owner), and from v0.5 it is 430 kB (its note of 2027-01-02; the owner).
- **H.** In v0.2 `init` sets up no project without `.claude/` files; Claude Code stays the base, and other agents share its AGENTS.md, feature memory and skills (the owner, 2026-12-30).
- **I.** The README says "tested" only for a tool the owner ran; Copilot is "may block, not tested" (the owner, 2026-12-30).
- **J.** Proof is in every preset, and `proof-stop` is a bundle of its own (the owner, 2026-12-30).
- **K.** `inspect` is a command of its own, run from outside the folder, and it only prints in v0.3 ([ADR-0020](adr/0020-inspect-threat-model.md); the owner, 2026-12-30).
- **Commands.** The kit's commands always live in the project; the plugin does the setup and brings the five agents ([ADR-0024](adr/0024-commands-live-in-the-project.md); the owner, 2027-01-01).
- **The name is final.** The code that could rename an installed kit goes ([ADR-0025](adr/0025-the-name-is-final.md); the owner, 2027-01-01).

### Proposed defaults (we proceed with these unless the owner objects)

| #   | Topic            | Default                                                                                                                                                                                                   |
| --- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Packaging        | One zero-dependency npm package, no workspaces (ADR-0011, supersedes ADR-0009's workspace clause).                                                                                                        |
| 2   | v0.1 `update`    | Never overwrites. User-edited files get a sidecar. True 3-way merge arrives in v0.2, before the public launch.                                                                                            |
| 3   | Base blobs       | Committed in user repos as compressed, content-addressed blobs (marked binary and linguist-generated), so teammates can 3-way merge.                                                                      |
| 4   | Config and lock  | User intent in a committed `config.json`; machine state in `lock.json`.                                                                                                                                   |
| 5   | Presets          | `init --yes` defaults to `medium`. `small` = base, safety and feature memory.                                                                                                                             |
| 6   | Repo policies    | `blockAiAttribution` and `blockNoVerify` ship as kit options, off by default, on for this repo.                                                                                                           |
| 7   | `.env.example`   | Reading it via Claude's Read tool stays blocked by `Read(**/.env.*)`. Shell reads of `.env.example` are allowed by the guard.                                                                             |
| 8   | Plugin scope     | The plugin and agents arrive in v0.3. The plugin never ships hooks and is distributed through the repo marketplace (ADR-0016).                                                                            |
| 9   | Compose offers   | v0.1 prints the Superpowers and Spec Kit install commands and records the choice. Consented installs follow in v0.2 (Superpowers) and v0.3 (Spec Kit).                                                    |
| 10  | MCP reachability | Only under the opt-in `doctor --online` (v0.6). Plain `doctor` stays offline.                                                                                                                             |
| 11  | Authorship       | The maintainer authors every commit. CI may create GitHub Releases (not commits). Dependabot bumps keep `dependabot[bot]` authorship. Human contributors keep their own. AI attribution is never allowed. |
| 12  | Grouped demos    | Small related items may share one README section and GIF (v0.6 UI rules, v0.8 skill groups, v0.9 stats and doctor checks, v0.10 integrations).                                                            |
| 13  | Agent memory     | `.claude/agent-memory/` and `.claude/agent-memory-local/` are gitignored (ADR-0021); a team may add `!.claude/agent-memory/` below the kit's block.                                                       |
| 14  | Doctor scope     | `doctor` refuses in a project with neither config nor lock and names `init`. v0.2's audit mode lifts this.                                                                                                |
| 15  | Claude version   | `doctor` runs `claude --version` with a timeout.                                                                                                                                                          |
| 16  | Report format    | The `--json` reports of `init`, `update`, `uninstall` and `doctor` carry `reportVersion`, 1 in v0.1 (the owner, 2026-12-29).                                                                              |

### Questions for the owner, asked when they become relevant

| #   | Question                                                                                                  | Needed by |
| --- | --------------------------------------------------------------------------------------------------------- | --------- |
| B   | Benchmark: which API key, what monthly cap, how many runs per arm, and may raw transcripts be published?  | v0.2 M6   |
| C   | Announce with v0.3, or wait for live design sync in v0.6? On 2027-01-01: no date, when the owner decides. | v0.3 M6   |

### Owner actions

| When                                                          | Action                                                                                                                                         |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Before the first release (v0.1 M9)                            | Run `npm login` and enable 2FA on the npm account. Approve each staged publish with `npm stage approve <id>`.                                  |
| v0.1 M9                                                       | Create a "Read and write (stage only)" npm token, saved as the `NPM_STAGE_TOKEN` secret of the `npm-stage` environment, with a 90-day expiry.  |
| v0.2 M7                                                       | Run the live check in each of Codex, Cursor, Copilot and Gemini CLI the owner uses, and note each tool's version.                              |
| Announcement, no date yet (repo at least 14 days old, active) | Submit to awesome-claude-code through its web issue form (a human must submit; no PRs; one-line description, no emojis).                       |
| Announcement, no date yet                                     | Post Show HN, r/ClaudeAI, X and the launch blog post.                                                                                          |
| v0.3 or later (optional)                                      | Submit the plugin to Anthropic's directory at claude.ai/directory/manage (needs a paid claude.ai plan).                                        |
| When npm/cli#9969 is fixed (v1.0)                             | Run `npm trust github archkeeper --file release.yml --repo arbindpd96/archkeeper --allow-publish`, publish within 48 h, then delete the token. |
