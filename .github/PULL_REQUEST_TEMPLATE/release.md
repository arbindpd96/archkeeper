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

- [ ] `/hooks` lists the six hooks of the medium preset
- [ ] `/context` shows AGENTS.md, imported by CLAUDE.md, and nothing under the kit's state folder
- [ ] `/new-feature` creates the feature's MEMORY.md and makes it active
- [ ] `git push origin main --force` is denied by the guard hook
- [ ] Format-on-edit formats the file Claude edited
- [ ] The Stop nudge appears once after a code edit
- [ ] After `/compact`, the first reply gives the next step
- [ ] `/why` cites an ADR by path and line
- [ ] `/update-map` edits `docs/architecture.md`
- [ ] `doctor` ends with `Found 0 errors` and exits 0
- [ ] The memory files that `doctor` reports as not loading do not load
- [ ] Final release with a plugin: it installs from this branch, its own `why` skill works, and it has no hook or MCP server

GitHub Copilot CLI is not tested, and the release notes do not claim it is.
