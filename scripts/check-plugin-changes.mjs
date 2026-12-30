#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { exitWith, git, gitRevision } from './lib.mjs';

const USAGE = 'Usage: node scripts/check-plugin-changes.mjs <base> <head>';
const NEXT_STEP = 'Fetch the full history (actions/checkout fetch-depth: 0) and pass two existing commits.';

/** Runs git for this check, whose failures all have the same cause. */
function ask(args, action) {
  return git(args, { action, nextStep: NEXT_STEP });
}

/** The version in package.json at a commit. */
function versionAt(commit) {
  return JSON.parse(ask(['show', `${commit}:package.json`], `read package.json at ${commit}`)).version;
}

/**
 * The final version the pull request changes package.json to, if it does: compared with where the branch left its base,
 * so a release merged from main is none. Nor is a prerelease: main is the plugin's only channel, so a candidate there
 * would reach every user.
 */
function newFinalVersion(base, head) {
  const version = versionAt(head);
  if (version.includes('-')) return undefined;
  const start = ask(['merge-base', base, head], `find where ${head} left ${base}`).trim();
  return version === versionAt(start) ? undefined : version;
}

/** Whether one of the pull request's commits is the version's `chore(release): vX.Y.Z` (ADR-0013). */
function hasReleaseCommit(base, head, version) {
  const subjects = ask(['log', '--format=%s', `${base}..${head}`, '--'], 'list the commits').split('\n');
  return subjects.includes(`chore(release): v${version}`);
}

const [base, head] = [process.argv[2], process.argv[3]].map((value) => gitRevision(value, USAGE));
const version = newFinalVersion(base, head);
const release = version !== undefined && hasReleaseCommit(base, head, version);
const range = `${base}...${head}`;
const changed = ask(
  ['diff', '--name-only', '--no-renames', '-z', range, '--', 'plugin', '.claude-plugin'],
  `compare ${base} with ${head}`,
)
  .split('\0')
  .filter(Boolean);
if (!release && changed.length > 0) {
  exitWith(
    'check-plugin-changes: only the pull request of a final release may change the plugin (ADR-0016), and this one ' +
      `changes ${changed.join(', ')}.\nmain serves the plugin to its users, so it changes with the version, and a ` +
      'prerelease leaves it alone. Leave these files as they are on main: the final release commit, ' +
      'chore(release): vX.Y.Z, builds them again.',
    1,
  );
}
if (version !== undefined && !release) {
  exitWith(
    `check-plugin-changes: this pull request changes the version to ${version}, but none of its commits is ` +
      `chore(release): v${version} (ADR-0013).\nGive the release commit exactly that subject. If this is no release, ` +
      'leave the version as it is on the base branch.',
    1,
  );
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `release=${String(release)}\n`);
process.stdout.write(
  release
    ? 'check-plugin-changes: a final release, so the plugin must match its build.\n'
    : 'check-plugin-changes: no final release, and the plugin is unchanged.\n',
);
