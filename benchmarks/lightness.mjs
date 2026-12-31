#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { exitWith } from '../scripts/lib.mjs';
import { lightnessTable } from './lightness-table.mjs';

const root = path.resolve(import.meta.dirname, '..');
// npm pack needs no network; offline mode makes npm fail rather than open a connection (ADR-0018).
const OFFLINE = { npm_config_offline: 'true', npm_config_update_notifier: 'false', GITHUB_STEP_SUMMARY: '' };

/**
 * Runs one of the repo's measuring scripts and returns what it prints, or exits with its error. A script that printed
 * its table and then failed, as both do while the README is out of date, still gives the numbers to correct it with.
 */
function measure(script) {
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', script)], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...OFFLINE },
  });
  if (run.status !== 0) {
    const problem = `lightness: scripts/${script} failed:\n${run.error?.message ?? run.stderr}`;
    if (!/^\|/m.test(run.stdout ?? '')) exitWith(problem, 1);
    process.stderr.write(`${problem}\n`);
    process.exitCode = 1;
  }
  return run.stdout;
}

// One after the other: context-budget times each init, which a script running beside it would slow down.
const context = measure('context-budget.mjs');
const sizes = measure('check-package.mjs');
try {
  process.stdout.write(`${lightnessTable(context, sizes)}\n`);
} catch (error) {
  exitWith(`lightness: ${error.message}. Match benchmarks/lightness-table.mjs to the scripts' tables.`, 1);
}
