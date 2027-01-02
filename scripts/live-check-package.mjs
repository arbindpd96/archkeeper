#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../src/core/brand.ts';
import { addToSummary, exitWith, git, setOutputs } from './lib.mjs';

const USAGE = `Usage: TAG=v1.2.3 node scripts/live-check-package.mjs <new folder>

Before the owner's click: fetches the package that the Release workflow built for a tag, and checks that it is the one
the live check is about. It starts no Claude Code and needs no sign-in.`;
const RELEASE_TAG = /^v(\d{1,6}\.\d{1,6}\.\d{1,6})$/;
const MAIN = 'refs/heads/main';
/** The jobs of release.yml that pack the package, and pack it again on a clean machine. */
const PACKED_BY = ['Build and check the release', 'Rebuild on a clean machine and compare'];
const SKILL = 'plugin/skills/setup/SKILL.md';

const stop = (message) => exitWith(`live-check-package: ${message}`, 1);

function gh(...args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    return stop(`gh ${args[0]} ${args[1]} failed: ${String(error.stderr ?? error.message).trim()}`);
  }
}

function versionOf(tag) {
  const version = RELEASE_TAG.exec(tag)?.[1];
  return (
    version ?? stop('the tag has to be v and three numbers, such as v1.2.3. A prerelease has no plugin.')
  );
}

const isPacked = (run) => {
  const { jobs } = JSON.parse(gh('run', 'view', String(run), '--json', 'jobs'));
  return PACKED_BY.every((name) => jobs.some((job) => job.name === name && job.conclusion === 'success'));
};

/** Finds the Release run of the tag's commit whose package was built twice with the same bytes. */
function releaseRun(commit) {
  const found = gh(
    'run',
    'list',
    '--workflow',
    'release.yml',
    '--commit',
    commit,
    '--event',
    'push',
    '--json',
    'databaseId',
  );
  const run = JSON.parse(found)
    .map(({ databaseId }) => databaseId)
    .find(isPacked);
  return (
    run ??
    stop(
      'no Release run of this tag has built its package twice yet. Wait for its job "Rebuild", or look there.',
    )
  );
}

function fetchPackage(run, folder) {
  gh('run', 'download', String(run), '--name', 'release-tarball', '--dir', folder);
  const files = readdirSync(folder);
  const isOne = files.length === 1 && /^[\w.-]+\.tgz$/.test(files[0]);
  return isOne ? files[0] : stop('the Release run holds something else than one package.');
}

function checkVersion(file, version) {
  const manifest = JSON.parse(
    execFileSync('tar', ['-xzOf', file, 'package/package.json'], { encoding: 'utf8' }),
  );
  if (manifest.name !== BRAND.npmName || manifest.version !== version) {
    stop(`the package is ${manifest.name} ${manifest.version}, not ${BRAND.npmName} ${version}.`);
  }
}

function checkPlugin(commit, version) {
  const skill = git(['show', `${commit}:${SKILL}`], {
    action: `read ${SKILL} at the tag`,
    nextStep: 'The check types the command of that file, so a release without it cannot be checked.',
  });
  const isCalled = skill.includes(`${BRAND.npmName}@${version} setup`);
  if (!isCalled) stop(`the plugin at the tag does not call ${version}.`);
}

// The owner reads this before the click, perhaps for the first time.
const pageFor = (version, shasum) => `### Live check of ${BRAND.npmName} ${version}

**What to read and click:** if the name of this run ends with v${version}, click **Review deployments**, tick
**benchmark**, and click **Approve and deploy**. If you did not expect this, click **Reject**.

- Your click is your yes to two short calls to Claude with your plan, for this version only.
- They cost about 1 dollar at most, by Claude Code's own count. No bill comes, unless usage credits are switched on
  for your plan.
- They type the plugin's setup command in two made-up projects where nobody can answer. Nothing may be written there.
- Package: shasum \`${shasum}\`. The job **Stage on npm** has to show the same.
`;

function main(folder) {
  if (process.env.GITHUB_REF !== MAIN) stop('start it from the branch main.');
  const tag = process.env.TAG ?? '';
  const version = versionOf(tag);
  const commit = git(['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], {
    action: `find the tag ${tag}`,
    nextStep: 'Push the tag first.',
  }).trim();
  checkPlugin(commit, version);
  const tarball = fetchPackage(releaseRun(commit), folder);
  const file = path.join(folder, tarball);
  checkVersion(file, version);
  const bytes = readFileSync(file);
  const shasum = createHash('sha1').update(bytes).digest('hex');
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  setOutputs({ version, commit, tarball, integrity });
  addToSummary(pageFor(version, shasum));
  process.stdout.write(`live-check-package: ${tarball}, shasum ${shasum}, from the Release run of ${tag}.\n`);
}

const [folder, ...more] = process.argv.slice(2);
if (folder === undefined || more.length > 0) exitWith(USAGE, 2);
main(path.resolve(folder));
