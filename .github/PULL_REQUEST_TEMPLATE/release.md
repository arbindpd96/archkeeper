<!-- For release pull requests only: add ?template=release.md to the compare URL. Title: chore(release): vX.Y.Z -->

## Release

Version: `vX.Y.Z`. The steps are in `docs/releasing.md`.

- [ ] `CHANGELOG.md` reads well to a user, and `package.json` holds the version above
- [ ] `npm run check` and `npm run e2e` pass on this commit
- [ ] `CI passed` is green

## Live acceptance

<!-- Until the public announcement: replace this section with the result of an agent's short check of what the release changes, and say what was not checked (docs/releasing.md). -->

Run as `docs/testing/live-acceptance.md` says, on this commit: `npm run live-acceptance` prepares it. A step that fails blocks the release.

Claude Code version (`claude --version`): `…`
Operating system: `…`

**What the maintainer saw**

- [ ] `update` from the published version shows a plan and no conflict, and the design module turns on
- [ ] `/hooks` lists the five hooks of the design project
- [ ] `/sync-design` writes nothing before the yes, then the table has the new colour
- [ ] After a style sheet with a fixed colour, Claude names the token that the hook told it
- [ ] The teammate has four hooks of the kit before any plugin is installed
- [ ] After the teammate trusts the folder, `claude plugin marketplace list` names the marketplace
- [ ] The plugin installs with one command, and its details show five agents and no hook
- [ ] The plugin's `why` skill cites an ADR by its path
- [ ] The reviewer agent finds the planted bug and changes nothing
- [ ] The tester agent writes a test that shows the bug, and leaves the code alone
- [ ] `git push origin main --force` is denied by the guard hook

**The script's lists**

- [ ] The list of `--finish` has an x on every line
- [ ] `npm run live-permissions` ran, and its last block is in this pull request

GitHub Copilot CLI is not tested, and the release notes do not claim it is.
