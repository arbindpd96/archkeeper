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
 * Whether the pull request is a release: it changes the version, and one of its commits is that version's
 * `chore(release): vX.Y.Z` (ADR-0013).
 */
function isRelease(base, head) {
  const version = versionAt(head);
  if (version === versionAt(ask(['merge-base', base, head], `find where ${head} left ${base}`).trim())) {
    return false;
  }
  const subjects = ask(['log', '--format=%s', `${base}..${head}`, '--'], 'list the commits').split('\n');
  return subjects.includes(`chore(release): v${version}`);
}

const [base, head] = [process.argv[2], process.argv[3]].map((value) => gitRevision(value, USAGE));
const release = isRelease(base, head);
const range = `${base}...${head}`;
const changed = ask(
  ['diff', '--name-only', '--no-renames', '-z', range, '--', 'plugin', '.claude-plugin'],
  `compare ${base} with ${head}`,
)
  .split('\0')
  .filter(Boolean);
if (!release && changed.length > 0) {
  exitWith(
    `check-plugin-changes: only a release pull request may change the plugin (ADR-0016), and this one changes ` +
      `${changed.join(', ')}.\nmain serves the plugin to its users, so it changes with the version. Leave these ` +
      'files as they are on main: the release commit, chore(release): vX.Y.Z, builds them again.',
    1,
  );
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `release=${String(release)}\n`);
process.stdout.write(
  release
    ? 'check-plugin-changes: a release, so the plugin must match its build.\n'
    : 'check-plugin-changes: no release, and the plugin is unchanged.\n',
);
