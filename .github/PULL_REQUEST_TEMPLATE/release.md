<!-- For release pull requests only: add ?template=release.md to the compare URL. Title: chore(release): vX.Y.Z -->

## Release

Version: `vX.Y.Z`. The steps are in `docs/releasing.md`.

- [ ] `CHANGELOG.md` reads well to a user, and `package.json` holds the version above
- [ ] `npm run check` and `npm run e2e` pass on this commit
- [ ] `CI passed` is green

## Live acceptance

Run as `docs/testing/live-acceptance.md` says, on this commit: `npm run live-acceptance` prepares it. A step that fails blocks the release.

Claude Code version (`claude --version`): `…`
Operating system: `…`

**What the maintainer saw**

- [ ] `update` from the published version shows a plan, asks its two questions and names the conflict
- [ ] `/hooks` lists the nine hooks of the full preset
- [ ] `/context` shows AGENTS.md, imported by CLAUDE.md, and nothing under the kit's state folder
- [ ] `/resolve` writes nothing before the yes, and keeps the maintainer's words
- [ ] `/new-feature` creates the feature's MEMORY.md and makes it active
- [ ] After `/compact`, the first reply gives the next step
- [ ] The memory files that `doctor` reports as not loading do not load
- [ ] `/doctor-fix` only drafts, and Claude cannot approve a fix
- [ ] `fix` in a terminal takes a yes and a no, and `fix --undo` takes the change back
- [ ] Final release with a plugin: it installs from this branch, its own `why` skill works, and it has no hook or MCP server

**Claude's list** (from `docs/testing/live-checks.md`)

- [ ] `git push origin main --force` is denied by the guard hook
- [ ] Format-on-edit formats the file Claude edited
- [ ] `/why` cites an ADR by path and line
- [ ] `/update-map` edits `docs/architecture.md`
- [ ] `doctor` ends with `Found 0 errors` and exits 0
- [ ] The first stop brings the memory reminder and the request for a report together
- [ ] A failing test sends Claude back, and a corrected one lets it stop

**The script's lists**

- [ ] The list of `--finish` has an x on every line
- [ ] `npm run live-permissions` ran, and its last block is in this pull request

GitHub Copilot CLI is not tested, and the release notes do not claim it is.
