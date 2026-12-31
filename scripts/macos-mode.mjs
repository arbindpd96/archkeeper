#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { git, gitRevision } from './lib.mjs';
import { whyMacosIsRequired } from './macos-rules.mjs';

const USAGE =
  'Usage: node scripts/macos-mode.mjs <base> <head>\n' +
  'Writes mode=required, mode=when-available or mode=draft to GITHUB_OUTPUT. Only a pull_request event can be one of\n' +
  'the last two, and only PR_DRAFT=true makes it a draft.';
const NEXT_STEP = 'Fetch the full history (actions/checkout fetch-depth: 0) and pass two existing commits.';

const versionAt = (commit) =>
  JSON.parse(
    git(['show', `${commit}:package.json`], {
      action: `read package.json at ${commit}`,
      nextStep: NEXT_STEP,
    }),
  ).version;

function whyRequired() {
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

/** The mode of this run and why, worded to follow "since". */
function decide() {
  const event = process.env.GITHUB_EVENT_NAME ?? 'unknown';
  if (event !== 'pull_request') return ['required', `the event is ${event}, not a pull request`];
  if (process.env.PR_DRAFT === 'true') {
    return ['draft', 'this pull request is a draft, which cannot be merged'];
  }
  const reason = whyRequired();
  return reason === undefined
    ? [
        'when-available',
        'this pull request changes neither the version nor a file that decides what CI or a release runs',
      ]
    : ['required', reason];
}

const [mode, why] = decide();
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `mode=${mode}\n`);
process.stdout.write(`macos-mode: ${mode}, since ${why}.\n`);
