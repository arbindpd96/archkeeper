#!/usr/bin/env node
import { setOutputs } from './lib.mjs';
import { whyMacosIsRequired } from './macos-rules.mjs';
import { baseAndHead, changedFiles, mergeBase, versionAt } from './pull-request.mjs';

const USAGE =
  'Usage: node scripts/macos-mode.mjs <base> <head>\n' +
  'Writes mode=required, mode=when-available or mode=draft to GITHUB_OUTPUT. Only a pull_request event can be one of\n' +
  'the last two, and only PR_DRAFT=true makes it a draft.';

function whyRequired() {
  const [base, head] = baseAndHead(USAGE);
  return whyMacosIsRequired({
    files: changedFiles(base, head).map(({ file }) => file),
    versionBefore: versionAt(mergeBase(base, head)),
    versionAfter: versionAt(head),
  });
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
setOutputs({ mode });
process.stdout.write(`macos-mode: ${mode}, since ${why}.\n`);
