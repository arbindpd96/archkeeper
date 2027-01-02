# Releasing

The runbook for [ADR-0013](adr/0013-release-process.md). CI never commits and never publishes by itself: a `v*` tag push stages the release on npm, and nothing is public until the maintainer approves it with 2FA.

**Who does what, until the public announcement** ([note of 2027-01-01](adr/0013-release-process.md#notes)):

- **The maintainer's agents** do steps 1 to 3 and 5 without asking for each version. Every pull request is green and read by an agent who did not build it. Their short live check of what the release changes takes the place of the live acceptance.
- **The maintainer** approves on npm (step 4).

From the announcement on, the live acceptance is the maintainer's again, and so is the yes to each version. Every release then has its own live acceptance. How earlier releases were checked is in the [decision log](decisions.md).

## Every release

1. **Changesets.** Merged PRs carry `.changeset/*.md` files ([CONTRIBUTING](../CONTRIBUTING.md#changesets)).
2. **Version.** On a branch from an up-to-date `main`. The second command moves this repo's own setup to the new version, in the same commit:

   ```sh
   npm run version-packages
   npm run dogfood
   npm run build:plugin
   ```

   `version-packages` applies the changesets to `package.json`, `package-lock.json` and `CHANGELOG.md`. `dogfood` (from v0.1 M8) builds the CLI and runs its `update` here, since the kit's lock and config name its version; the `Dogfood` CI job fails without it. Run it in a normal terminal: it writes in `.claude/`, which Claude Code's sandbox protects. Neither step needs a token: the changelog names the commit that added each changeset.

   `build:plugin` writes `plugin/` and `.claude-plugin/` (ADR-0016). Run it after `version-packages`, since the plugin's manifest holds the version, and not at all for a prerelease. `main` is the plugin's only channel: once the release is merged, users get the new plugin when they run `claude plugin marketplace update archkeeper` and `claude plugin update archkeeper@archkeeper --scope project` (or the scope they installed it in), or by themselves if they turned on auto-update for this marketplace, which is off by default. The `Claude Code plugin` job fails a final release whose plugin differs from the build or was not validated by Claude Code, a new final version without its `chore(release): vX.Y.Z` commit, and any other pull request that changes these two folders, a prerelease's included. The plugin's first commit is the first final release after v0.3 M1.

   For a final release that is no patch, measure [the numbers in the README](../benchmarks/README.md#the-numbers-in-the-readme) now, after `dogfood`, which builds what they measure. Run `npm run context` first: if it asks for a new count of the tokens, make that before you go on, since `npm run numbers` says so only at its end, and then has to run again:

   ```sh
   npm run numbers -- --public --out benchmarks/results/numbers.json
   node scripts/readme-benchmark.mjs --write
   ```

   It took about 20 minutes on a Mac. The first minute measures times, so let nothing else run then. Look at the version and the day above the table: no check of the pull request notices when this step was left out.

   Review `CHANGELOG.md` and commit `chore(release): vX.Y.Z`. Then compare its author with that of the release before. Both lines must be the same:

   ```sh
   git log -2 --grep='^chore(release): v' --format='%an <%ae>'
   ```

   A new clone takes the name that git has for the whole computer. If they differ, set `user.name` and `user.email` in the clone and make the commit again, before you push.

   Open the PR with the [release template](../.github/PULL_REQUEST_TEMPLATE/release.md) (add `?template=release.md` to the compare URL). Do the live check on that commit, then merge the PR like any other: until the public announcement an agent's short check of what changed, with its result in the PR, and from then on the [live acceptance](testing/live-acceptance.md) with its list ticked.

3. **Tag and push.** On `main` at the release commit. If `benchmarks/agent-commands/result.json` holds a count for this version, compare the guard first:

   ```sh
   npm ci --ignore-scripts
   npm run build
   shasum -a 256 dist/hooks/guard-bash.mjs
   ```

   The sum must be this version's `guardSha256`. If it differs, set no tag: the count is of another guard. Take its row out of the README in a pull request first, and do not count the list again. Then:

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

4. **Approve.** Do steps 3 and 4 soon after the merge: from the merge on, people can get the new plugin, whose commands start exactly this version, and they fail until npm has it. Nothing is staged until the macOS jobs of the `Release` workflow have passed. If GitHub had no machine for them, choose **Re-run failed jobs** later. The build job holds no secret. It checks npm 11.15+, the tag against `package.json`, the `CHANGELOG.md` section, `private`, that the version is not below npm's `latest`, that the tagged commit is on `main`, and, for a final release, that the plugin in it matches its build. It removes the dev-only `prepare` script, runs every check, and packs the tarball. The rebuild job, on a machine of its own and with no secret, only installs, builds and packs the same commit, and stops the release unless its tarball is the same byte for byte. If it fails, compare the Node.js versions in both logs. Re-run all jobs only when they differ. Otherwise release nothing until you know why; if the version is already on npm, follow [Rollback](#rollback). The update job, also with no secret, sets projects up with the version npm tags `latest`, edits them as a user would, updates them with the new tarball, and stops the release if a byte of the user's is lost. When `latest` is the `0.0.1` placeholder, the version being released, or newer, it takes the last stable release before this one in `CHANGELOG.md` and says so in a notice. It passes without a test only when there is none. If that release never reached npm, or is too broken to update from, the job fails: add its version to `UNTESTABLE` in `scripts/previous-release.mjs` with a pull request. It tests that one step, on ubuntu: to test an update that skips a version, see [Updates that skip a version](#updates-that-skip-a-version). The stage job, in the `npm-stage` environment, installs nothing: it stages that tarball with an explicit dist-tag (`next` for prereleases, `latest` otherwise), and its job summary prints the tarball's shasum and the exact commands. Take the shasum and the commands only from the summary of the job **Stage on npm**: other jobs run code that could write on the same page.

   **First the live check, for a final release.** Once the rebuild job has passed, an agent or the maintainer starts the workflow **Live check** from `main` and types the tag. It types the plugin's setup command twice where nobody can answer, and looks whether a file was written. That takes two short calls to Claude with the maintainer's plan, about 1 dollar at most ([note of 2027-01-02](adr/0018-offline-no-telemetry.md#notes)), so it waits for a click that only the maintainer makes:

   > Open the run called "Live check of vX.Y.Z", click **Review deployments**, tick **benchmark**, and click **Approve and deploy**.

   Go on only when the run is green, both lines say `YES`, and its shasum is the one of **Stage on npm**. `NO` means that something was written: do not approve this release. `NOT ANSWERED` means that nobody knows yet: read the reason, and start it again. A prerelease has no plugin of its own, so the check refuses its tag.

   Then, in a normal terminal, log in, only for the approval, and look at the stage. Put the stage id where the commands say `STAGE_ID`:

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

5. **Verify.** The workflow polls the registry for an hour. Once you approve, it checks that npm serves exactly the tarball it built, runs `init --yes` from `archkeeper@X.Y.Z` on a copy of each example project on ubuntu (Node.js 22, 24 and 26), macOS and Windows (`scripts/registry-smoke.mjs`), and creates the GitHub Release from the CHANGELOG section. If you approved later, re-run only the **Wait for the approved publish** job. Re-running the whole workflow before you approve, or a **Stage on npm** job that failed after its upload, would stage the version a second time.

   If the release fails after the merge because of its code, leave the tag where it is and release the fix as the next patch version, since the merge has already given the plugin to its users. A final version that never reached npm goes into `UNTESTABLE` in that pull request, so that the update job starts from the one before it.

   If a **Registry smoke** job fails, choose **Re-run failed jobs** first: npm can take a few minutes to list a new version everywhere. Follow [Rollback](#rollback) only if it fails again on a package that installs but is broken.

## The tighter tarball

A release does not upload the file `npm pack` writes. The release's file holds npm's files, each byte for byte, in an order that packs better. `scripts/tight-tarball.mjs` puts them in that order, about 8 kB smaller, and stops unless every file is still there with the same header and content. It then compresses the archive again with [libdeflate](https://github.com/ebiggers/libdeflate), about 10 kB smaller, and stops unless Node.js's own zlib reads exactly that archive from the result. The size limit, the end-to-end tests, the clean rebuild and the stage all use that file, so its size and shasum differ from what a plain `npm pack` prints. To get the file yourself, run `node scripts/pack-tight.mjs <folder>` after a build.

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

Do not run `build:plugin` for a candidate. npm keeps candidates apart under `next`, but the plugin has no such channel: a candidate's plugin on `main` would go to every user. Leave `plugin/` and `.claude-plugin/` as the last final release committed them; CI fails a candidate that changes them.

Commit all of `.changeset/` with the release commit: `pre.json`, and the changesets, which `version-packages` moves to `.changeset/pre/`. Then tag `v0.1.0-rc.0`; it is staged under the `next` dist-tag. Each further changeset and `version-packages` run produces the next `rc.N`.

Before the final release, run `npx changeset pre exit`, then `version-packages`, `dogfood` and `build:plugin` for `0.1.0`. This deletes `pre.json` and `.changeset/pre/`, and writes a `## 0.1.0` section that repeats every entry of the candidates. That section becomes the GitHub Release, so edit it into short notes for users; the full entries stay under the candidate's section.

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

5. Tag the commit and push the tag, or, if it is already pushed, re-run all jobs of its `Release` run. The workflow finds the version on npm and skips staging. It still checks that npm serves the package it builds from the tag, compared as uncompressed tar files if the compressed ones differ, then runs the registry smoke test and the GitHub Release, which carries the source map of `dist/app.mjs`.

After the first approval, check `npm view archkeeper dist-tags`.

## The stage-only token and the npm-stage environment

The stage job reads `NPM_STAGE_TOKEN` from the `npm-stage` environment and refuses to start without it (#58).

- On npmjs.com, create a granular token with **Read and write (stage only)** for `archkeeper`, expiring in 90 days or less. It can stage but never publish directly.
- In the repository settings, open **Environments → npm-stage** (the first tag push creates it). Set its deployment rule to allow only tags matching `v*`, and optionally add yourself as a required reviewer.
- Save the token as an environment secret: `gh secret set NPM_STAGE_TOKEN --env npm-stage --repo arbindpd96/archkeeper`. Do not store it as a repository secret, which every workflow on every branch could read.
- Add a tag ruleset for `v*` that lets only you create tags and blocks updating and deleting them.
- When you create the token, put a reminder into your own calendar for a week before it expires. To rotate it, create a new token, set the secret again, and revoke the old token.

## Rollback

For a version that is public and broken. A published version can't be replaced, so this path has two halves: **stop new installs** (steps 1 to 4, half an hour at most), then **release a fixed patch** (steps 5 to 8, without hurry, because npm already gives out the good version).

A version that is only staged is not public, and nothing below is needed. Run `npm login` and `npm stage list archkeeper`, then `npm stage reject STAGE_ID` with the id from the list. It asks for your 2FA code.

It counts as broken when `setup` or `update` fails on ordinary projects, when a file of the user's is lost or overwritten, when a hook blocks normal work, or when a guard lets through what it promises to stop. A wrong word or a problem in one unusual project is a normal patch.

The commands use three versions. Put in the real ones: `BAD` is the broken version, `GOOD` the last one that worked, and `FIXED` the patch, one higher than `BAD`. Before a second stable release exists, `GOOD` can only be the last good candidate, or else the `0.0.1` notice, which installs nothing.

| #   | Step                                              | Who                        | At most           |
| --- | ------------------------------------------------- | -------------------------- | ----------------- |
| 1   | See the problem yourself, decide, and name `GOOD` | Maintainer, with an agent  | 10 minutes        |
| 2   | Point `latest` back at `GOOD`                     | Maintainer (npm, 2FA)      | 5 minutes, plus 5 |
| 3   | Deprecate `BAD`                                   | Maintainer (npm, 2FA)      | 3 minutes         |
| 4   | Tell the people who have it                       | Agent drafts, owner posts  | 10 minutes        |
| 5   | Fix it, with a test that fails without the fix    | Agent                      | No limit          |
| 6   | The hotfix pull request, green                    | Agent                      | 20 minutes        |
| 7   | Tag it, wait for the stage, live check, approve   | Agent, then the maintainer | 35 minutes        |
| 8   | Verify and tidy up                                | Agent                      | 10 minutes        |

Steps 6 to 8 were timed on `0.1.0-rc.0`: 8 to 11 minutes of CI, 8 minutes from the tag to the stage, and 1 minute from the approval to the GitHub Release. They count from the moment GitHub has a macOS machine. It once took two hours to get one. Wait for it: a release needs the macOS jobs, and `latest` is safe by then.

### Stop new installs

**1. Decide.** Try the reported case with `npx archkeeper@BAD` in a copy of the project, never in the real one. If you can't tell within 10 minutes, go back to `GOOD` anyway: step 2 is easy to undo, a broken install is not.

**2. Point `latest` back.** In a normal terminal, since a guard asks about these commands inside Claude Code:

```sh
npm login
npm dist-tag add archkeeper@GOOD latest
npm view archkeeper dist-tags
```

npm lets its answers be cached for 5 minutes. After that, `npx archkeeper` runs `GOOD`, also for someone who ran `BAD` before, unless archkeeper is installed in their project or globally: `npx` takes that copy first.

For a broken candidate, use `next` in place of `latest`. If there is no good candidate to go back to, take the tag away instead: `npm dist-tag rm archkeeper next`.

**3. Deprecate the broken version**, so that npm warns whoever installs it by number:

```sh
npm deprecate archkeeper@BAD "Broken: <why>. Use GOOD, or FIXED once it is out."
npm logout
```

**4. Tell people.** Open an issue, pin it, and put the same text on top of the GitHub Release. Say what breaks, who is affected, what to do now, and that a fix is coming. For a security problem, name no details yet (see below).

```sh
gh issue pin NUMBER
gh release view vBAD --json body --jq .body > ../notes.md
```

If the second line finds no release, skip the next two commands: the workflow makes one only after the **Registry smoke** jobs pass, and the pinned issue is enough. Otherwise write the warning above the old text in `../notes.md`, since the next command replaces the whole text. The file lies outside the repository so that the hotfix can't pick it up.

```sh
gh release edit vBAD --notes-file ../notes.md
```

Only if `GOOD` is a final release, since GitHub refuses to mark a candidate as the latest:

```sh
gh release edit vGOOD --latest
```

**Going back does not repair a project that `BAD` already set up.** An older archkeeper refuses such a project: its `update` and `remove` stop with "newer than this one" and change nothing. Their message says to run `npx archkeeper@latest`, which is the older version now, so it leads in a circle until `FIXED` is out. Say that in the text, and give these people one of two ways:

- Wait for the patch, then run `npx archkeeper@FIXED update`. If a hook gets in the way until then, `"disableAllHooks": true` in `.claude/settings.local.json` turns off every hook, **the guards included**.
- Take it out now with the same version that put it in: `npx archkeeper@BAD remove` (`uninstall` before 0.4.0). Don't suggest this when `remove` is what is broken.

**The plugin does not go back.** It has no dist-tag, and its version pins it: users keep the bad copy until `main` has a new, higher version. So a bad plugin always needs the patch, with `build:plugin`. Putting the old files back under the old version changes nothing for them.

### Release the patch

**5. Fix it on a branch from an up-to-date `main`.** Often the best fix is `git revert` of the change that broke it. The release workflow accepts only a tag on `main`, so the patch ships everything `main` holds. For that reason, from the public announcement on, nothing but fixes merges to `main` in the week after a public release. Until then new features may merge at any time. If one is on `main` that should not go out with the patch, revert it in the same pull request.

**6. One pull request, two commits.** The first is the fix, with its test and a `patch` changeset. The second is the release, made as in [Every release](#every-release), step 2:

```sh
npm run version-packages
npm run dogfood
npm run build:plugin
npm pkg get version
git status --short
```

- `dogfood` writes in `.claude/`, so it needs a normal terminal, or a clone outside the folder the agent's session runs in.
- Leave out `build:plugin` as long as no release has shipped the plugin.
- Leave out the numbers too: the line above the table names the version they belong to.
- The version must print `FIXED`. If not, another changeset is on `main`: go back to step 5.
- `git status` may list only the files of the release: `package.json`, `package-lock.json`, `CHANGELOG.md`, and files in `.changeset/`, `.archkeeper/`, `.claude/`, `plugin/` and `.claude-plugin/`, or a kit block in a file such as `AGENTS.md`. Take anything else out first.

```sh
git add -A
git commit -m "chore(release): vFIXED"
node scripts/check-release.mjs --tag vFIXED
```

Then open the pull request:

- Title it `chore(release): vFIXED`, use the release template, and **add the label `no-release` when you open it**. The release commit uses up the changeset, so the `Changeset` job finds none and fails without the label.
- Merge by rebase, not squash, so that the fix and the release stay two commits.

**7. Tag and approve** as in [Every release](#every-release), steps 3 and 4. Until the public announcement, agents push this tag too ([note of 2027-01-01](adr/0013-release-process.md#notes)). The live check runs while the stage job works, and must pass before the approval. The approval moves `latest` to `FIXED` by itself.

The release workflow tests the update from the version `latest` points at, which is `GOOD` now, not from the broken one. Test that one by hand too, as [Updates that skip a version](#updates-that-skip-a-version) shows, with `BAD` after `--from`.

**8. Verify and tidy up.** The five **Registry smoke** jobs are green, and `npm view archkeeper dist-tags` shows `FIXED` as `latest`. Run the reported case again with `npx archkeeper@latest`. Then change the deprecation text to "Use FIXED.", update the pinned issue, answer the first reporter, and add what went wrong to `docs/mistakes.md`.

### What can be undone

| Action                          | Way back                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `latest` moved                  | Move it again, at any time                                                                                               |
| A version deprecated            | `npm deprecate archkeeper@BAD ""`                                                                                        |
| A pinned issue, a release text  | Edit it                                                                                                                  |
| A version published             | **None.** Its number is used up for good, even after an unpublish                                                        |
| A version unpublished           | **None.** npm allows it within 72 hours if no other package depends on it, and it breaks everyone who names that version |
| What `BAD` did in a project     | Only there: the backup in `.archkeeper/local/backup/`, or the project's git history                                      |
| A plugin update already fetched | Only a higher version replaces it                                                                                        |

Unpublish only when the package holds something that must not stay public, such as a secret, and change that secret as well: others may have a copy.

### When it is a security problem

- Keep the report in its private [security advisory](../SECURITY.md), and answer within 72 hours.
- Do steps 2 and 3 first. Write "Security problem, details follow" as the reason, and nothing about how it works.
- The fix becomes public with its pull request. So open it only when the owner has time to approve the release the same day, and publish the advisory once `FIXED` is on npm.
- If `NPM_STAGE_TOKEN` may have leaked, revoke it on npmjs.com first. It can only stage, so check `npm stage list archkeeper` and reject what you don't know. Then make [a new one](#the-stage-only-token-and-the-npm-stage-environment), or the patch can't be staged.

### Rehearse it

Once before the public announcement, and again when this path or the release workflow changes.

- **An agent, in a throwaway clone:** steps 5 and 6 on a small change, up to a local tag that is never pushed. In Claude Code's sandbox, set `npm_config_cache` to a folder it may write to.
- **Only the maintainer, since it needs the npm account (5 minutes):** log in, put a harmless tag on a version that exists, look, and take it off again. `latest` does not change:

  ```sh
  npm login
  npm dist-tag add archkeeper@GOOD rehearsal
  npm view archkeeper dist-tags
  npm dist-tag rm archkeeper rehearsal
  npm logout
  ```

  Write down how long it took. A real approval, the plugin's update and `npm deprecate` are not covered by this.

## Trusted publishing

npm/cli#9969 blocks trusted publishing for this repo, so there is no `id-token: write` and no provenance yet. Once it is fixed:

1. Run `npm trust github archkeeper --file release.yml --repo arbindpd96/archkeeper --allow-publish` (npm 11.15+, 2FA).
2. Add `id-token: write` to the stage job, and publish within 48 hours, before the unvalidated trust config expires.
3. Delete the `NPM_STAGE_TOKEN` secret, revoke the token, and set the package to require 2FA and disallow tokens.
