#!/usr/bin/env node
import { exitWith, setOutputs } from './lib.mjs';
import { baseAndHead, changedFiles, historyGit, mergeBase, versionAt } from './pull-request.mjs';

const USAGE = 'Usage: node scripts/check-plugin-changes.mjs <base> <head>';

/** The final version the pull request changes package.json to, or undefined when it does not release one. */
function newFinalVersion(base, head) {
  const version = versionAt(head);
  // main is the plugin's only channel, so a release candidate there would reach every user.
  if (version.includes('-')) return undefined;
  // Compared with where the branch left its base, since a release merged from main is not this pull request's own.
  return version === versionAt(mergeBase(base, head)) ? undefined : version;
}

/** Whether one of the pull request's commits is the version's `chore(release): vX.Y.Z` (ADR-0013). */
function hasReleaseCommit(base, head, version) {
  const subjects = historyGit(['log', '--format=%s', `${base}..${head}`, '--'], 'list the commits');
  return subjects.split('\n').includes(`chore(release): v${version}`);
}

const [base, head] = baseAndHead(USAGE);
const version = newFinalVersion(base, head);
const release = version !== undefined && hasReleaseCommit(base, head, version);
const changed = changedFiles(base, head, ['plugin', '.claude-plugin']).map(({ file }) => file);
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
setOutputs({ release });
process.stdout.write(
  release
    ? 'check-plugin-changes: a final release, so the plugin must match its build.\n'
    : 'check-plugin-changes: no final release, and the plugin is unchanged.\n',
);
