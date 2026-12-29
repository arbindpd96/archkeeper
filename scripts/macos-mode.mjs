#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { git, gitRevision } from './lib.mjs';
import { whyMacosIsRequired } from './macos-rules.mjs';

const USAGE =
  'Usage: node scripts/macos-mode.mjs <base> <head>\n' +
  'Writes mode=required or mode=when-available to GITHUB_OUTPUT. Only a pull_request event can be when-available.';
const NEXT_STEP = 'Fetch the full history (actions/checkout fetch-depth: 0) and pass two existing commits.';

const versionAt = (commit) =>
  JSON.parse(
    git(['show', `${commit}:package.json`], {
      action: `read package.json at ${commit}`,
      nextStep: NEXT_STEP,
    }),
  ).version;

function whyRequired() {
  const event = process.env.GITHUB_EVENT_NAME ?? 'unknown';
  if (event !== 'pull_request') return `the event is ${event}, not a pull request`;
  const [base, head] = [process.argv[2], process.argv[3]].map((value) => gitRevision(value, USAGE));
  const start = git(['merge-base', base, head], {
    action: `compare ${base} with ${head}`,
    nextStep: NEXT_STEP,
  }).trim();
  const files = git(['diff', '--name-only', '--no-renames', '-z', start, head, '--'], {
    action: `list the files changed from ${start} to ${head}`,
    nextStep: NEXT_STEP,
  })
    .split('\0')
    .filter(Boolean);
  return whyMacosIsRequired({ files, versionBefore: versionAt(start), versionAfter: versionAt(head) });
}

const reason = whyRequired();
const mode = reason === undefined ? 'when-available' : 'required';
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `mode=${mode}\n`);
process.stdout.write(
  reason === undefined
    ? 'macos-mode: when-available, since this pull request changes neither the version nor the CI and release workflows.\n'
    : `macos-mode: required, since ${reason}.\n`,
);
