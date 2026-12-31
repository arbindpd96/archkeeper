# Releasing

The runbook for [ADR-0013](adr/0013-release-process.md). The maintainer follows it; for releases up to 0.3.0, the maintainer's agents may do steps 2 and 3, except the live acceptance, and merge once every check is green ([note of 2026-12-30](adr/0013-release-process.md#notes)). The live acceptance stays the maintainer's, and every release has its own, with one exception: 0.1.0, 0.2.0 and 0.3.0 share one, on 0.3.0, and the first two go out on their automatic tests ([decided on 2026-12-31](decisions.md)). CI never commits and never publishes by itself: a `v*` tag push stages the release on npm, and nothing is public until you approve it with 2FA.

## Every release

1. **Changesets.** Merged PRs carry `.changeset/*.md` files ([CONTRIBUTING](../CONTRIBUTING.md#changesets)).
2. **Version.** On a branch from an up-to-date `main`. The second command moves this repo's own setup to the new version, in the same commit:

   ```sh
   npm run version-packages
   npm run dogfood
   ```

   `version-packages` applies the changesets to `package.json`, `package-lock.json` and `CHANGELOG.md`. `dogfood` (from v0.1 M8) builds the CLI and runs its `update` here, since the kit's lock and config name its version; the `Dogfood` CI job fails without it. Run it in a normal terminal: it writes in `.claude/`, which Claude Code's sandbox protects. Neither step needs a token: the changelog names the commit that added each changeset. Review `CHANGELOG.md`, commit `chore(release): vX.Y.Z`, and open the PR with the [release template](../.github/PULL_REQUEST_TEMPLATE/release.md) (add `?template=release.md` to the compare URL). Run the [live acceptance](testing/live-acceptance.md) on that commit and tick its list, then merge the PR like any other.

3. **Tag and push.** On `main` at the release commit:

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

4. **Approve.** Nothing is staged until the macOS jobs of the `Release` workflow have passed. If GitHub had no machine for them, choose **Re-run failed jobs** later. The build job holds no secret. It checks npm 11.15+, the tag against `package.json`, the `CHANGELOG.md` section, `private`, that the version is not below npm's `latest`, and that the tagged commit is on `main`. It removes the dev-only `prepare` script, runs every check, and packs the tarball. The rebuild job, on a machine of its own and with no secret, only installs, builds and packs the same commit, and stops the release unless its tarball is the same byte for byte. If it fails, compare the Node.js versions in both logs. Re-run all jobs only when they differ. Otherwise release nothing until you know why; if the version is already on npm, follow [Rollback](#rollback). The update job, also with no secret, sets projects up with the version npm tags `latest`, edits them as a user would, updates them with the new tarball, and stops the release if a byte of the user's is lost. When `latest` is the `0.0.1` placeholder, the version being released, or newer, it takes the last stable release before this one in `CHANGELOG.md` and says so in a notice. It passes without a test only when there is none. If that release never reached npm, or is too broken to update from, the job fails: add its version to `UNTESTABLE` in `scripts/previous-release.mjs` with a pull request. It tests that one step, on ubuntu: to test an update that skips a version, see [Updates that skip a version](#updates-that-skip-a-version). The stage job, in the `npm-stage` environment, installs nothing: it stages that tarball with an explicit dist-tag (`next` for prereleases, `latest` otherwise), and its job summary prints the tarball's shasum and the exact commands. Take the shasum and the commands only from the summary of the job **Stage on npm**: other jobs run code that could write on the same page. In a normal terminal, log in, only for the approval, and look at the stage. Put the stage id where the commands say `STAGE_ID`:

   ```sh
   npm login
   npm stage list archkeeper
   npm stage view STAGE_ID
   ```

   Go on only if the list shows this one stage and the shasum is the one in the job summary. If not, run `npm stage reject STAGE_ID`, which discards the stage, and `npm logout`. The approval asks for your 2FA code:

   ```sh
   npm stage approve STAGE_ID
   npm logout
   ```

   Inside Claude Code, a `!` command has no TTY to prompt on, so add `--otp=` and the code (docs/mistakes.md). `npm stage download STAGE_ID` fetches the staged tarball.

5. **Verify.** The workflow polls the registry for an hour. Once you approve, it checks that npm serves exactly the tarball it built, runs `init --yes` from `archkeeper@X.Y.Z` on a copy of each example project on ubuntu (Node.js 22, 24 and 26), macOS and Windows (`scripts/registry-smoke.mjs`), and creates the GitHub Release from the CHANGELOG section. If you approved later, re-run only the **Wait for the approved publish** job. Re-running the whole workflow before you approve would stage the version a second time.

   If a **Registry smoke** job fails, choose **Re-run failed jobs** first: npm can take a few minutes to list a new version everywhere. Follow [Rollback](#rollback) only if it fails again on a package that installs but is broken.

## The tighter tarball

A release does not upload the file `npm pack` writes. `scripts/tight-tarball.mjs` compresses the same content again with [libdeflate](https://github.com/ebiggers/libdeflate), about 10 kB smaller, and stops unless Node.js's own zlib reads exactly npm's bytes from the result. The size limit, the end-to-end tests, the clean rebuild and the stage all use that file, so its size and shasum differ from what a plain `npm pack` prints. To get the file yourself, run `node scripts/pack-tight.mjs <folder>` after a build.

## Updates that skip a version

The update job starts from one version only, normally npm's `latest`. Before a minor release, test the update from each older minor by hand too, such as 0.1 to 0.3, since users may skip one. On the release commit, with the older version in place of `0.1.0`:

```sh
npm ci --ignore-scripts
previous="$(mktemp -d)"
node scripts/previous-release.mjs "$(node -p "require('./package.json').version")" "$previous" --from 0.1.0
KIT_E2E_FROM="$previous/archkeeper-0.1.0.tgz" npm run e2e -- test/e2e/upgrade.e2e.ts
```

Without `KIT_E2E_TO` the test packs this checkout, under the version after the old one.

## Release candidates

`npm pkg delete private` is for the first candidate only: nothing else removes the field, and the release guards refuse it. `dogfood` runs after every version change, as above.

```sh
npx changeset pre enter rc
npm run version-packages
npm pkg delete private
npm run dogfood
```

Commit all of `.changeset/` with the release commit: `pre.json`, and the changesets, which `version-packages` moves to `.changeset/pre/`. Then tag `v0.1.0-rc.0`; it is staged under the `next` dist-tag. Each further changeset and `version-packages` run produces the next `rc.N`.

Before the final release, run `npx changeset pre exit`, then `version-packages` and `dogfood` again for `0.1.0`. This deletes `pre.json` and `.changeset/pre/`, and writes a `## 0.1.0` section that repeats every entry of the candidates. That section becomes the GitHub Release, so edit it into short notes for users; the full entries stay under the candidate's section.

## Fallback: publish from your laptop

Every release goes through the workflow, the first candidate included ([ADR-0013's note of 2026-12-29](adr/0013-release-process.md#notes)). Use this section only when its stage job cannot use the token. The commands name `0.1.0-rc.0`; put in the version you release. Stay in one terminal window, since later steps use the `$packed` folder of step 2.

The name is reserved by a notice-only `0.0.1` placeholder on `latest`, so the first real version must be higher (planned: `0.1.0-rc.0`). Always pass an explicit `--tag`: without one, npm refuses any version at or below `0.0.1`.

1. Enable 2FA on the npm account. Merge the release commit, made as [Release candidates](#release-candidates) says, `"private": true` removed.
2. From a clean checkout of that commit, run the same guards and checks as the workflow while logged out of npm, so no dev dependency runs beside your npm session:

   ```sh
   npm ci --ignore-scripts
   node scripts/check-release.mjs --tag v0.1.0-rc.0
   npm pkg delete scripts.prepare
   npm run check && npm run package -- --release
   packed="$(mktemp -d)" && node scripts/pack-release.mjs "$packed"
   ```

3. Compare your build with the one CI made of the same commit on ubuntu, once `main`'s CI run has finished. The workflow later compares the published files with an ubuntu build, and a published version cannot be replaced, so stop here if anything differs:

   ```sh
   run="$(gh run list --workflow ci.yml --branch main --commit "$(git rev-parse HEAD)" --limit 1 --json databaseId --jq '.[0].databaseId')"
   gh run view "$run" --log | grep -oE '[0-9a-f]{64}  [[:alnum:]_./-]+' | sort -u > "$packed/ci.sha256"
   node scripts/compare-builds.mjs dist dist | grep -oE '[0-9a-f]{64}  [[:alnum:]_./-]+' | sort -u > "$packed/laptop.sha256"
   diff "$packed/ci.sha256" "$packed/laptop.sha256" && echo "Same build"
   ```

4. Log in only to stage and approve the packed tarball, then log out. The second command prints the stage id:

   ```sh
   npm login
   npm stage publish "$packed/archkeeper-0.1.0-rc.0.tgz" --registry https://registry.npmjs.org/ --access public --tag next --ignore-scripts
   ```

   Put that id where the next commands say `STAGE_ID`:

   ```sh
   npm stage view STAGE_ID
   ```

   Go on only if it shows the shasum `pack-release` printed in step 2. If it differs, run `npm stage reject STAGE_ID` instead of the approval:

   ```sh
   npm stage approve STAGE_ID
   npm logout
   git checkout -- package.json
   ```

5. Tag the commit and push the tag, or, if it is already pushed, re-run all jobs of its `Release` run. The workflow finds the version on npm and skips staging. It still checks that npm serves the package it builds from the tag, compared as uncompressed tar files if the compressed ones differ, then runs the registry smoke test and the GitHub Release, which carries the source map of `dist/main.mjs`.

After the first approval, check `npm view archkeeper dist-tags`.

## The stage-only token and the npm-stage environment

The stage job reads `NPM_STAGE_TOKEN` from the `npm-stage` environment and refuses to start without it (#58).

- On npmjs.com, create a granular token with **Read and write (stage only)** for `archkeeper`, expiring in 90 days or less. It can stage but never publish directly.
- In the repository settings, open **Environments → npm-stage** (the first tag push creates it). Set its deployment rule to allow only tags matching `v*`, and optionally add yourself as a required reviewer.
- Save the token as an environment secret: `gh secret set NPM_STAGE_TOKEN --env npm-stage --repo arbindpd96/archkeeper`. Do not store it as a repository secret, which every workflow on every branch could read.
- Add a tag ruleset for `v*` that lets only you create tags and blocks updating and deleting them.
- When you create the token, open an `owner-action` issue to rotate it, due a week before it expires. To rotate, create a new token, set the secret again, and revoke the old token.

## Rollback

npm versions are immutable, so roll forward:

- Deprecate the bad version: `npm deprecate archkeeper@X.Y.Z "Broken: <why>. Use X.Y.W."`
- Point the dist-tag back at a good version: `npm dist-tag add archkeeper@<good> latest` (or `next`). Before a second stable release exists, the only versions to go back to are the last good candidate and the `0.0.1` notice.
- Release a fixed patch. The release workflow then tests the update from the version `latest` points at, not from the broken one. Test that one by hand too, as [Updates that skip a version](#updates-that-skip-a-version) shows, with the broken version after `--from`.
- Unpublish only as a last resort, within npm's 72-hour window.

## Trusted publishing

npm/cli#9969 blocks trusted publishing for this repo, so there is no `id-token: write` and no provenance yet. Once it is fixed:

1. Run `npm trust github archkeeper --file release.yml --repo arbindpd96/archkeeper --allow-publish` (npm 11.15+, 2FA).
2. Add `id-token: write` to the stage job, and publish within 48 hours, before the unvalidated trust config expires.
3. Delete the `NPM_STAGE_TOKEN` secret, revoke the token, and set the package to require 2FA and disallow tokens.
