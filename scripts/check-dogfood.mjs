#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { exitWith } from './lib.mjs';

// A user may edit a kit file or block, so doctor only notes it. In this repository it is drift.
const EDITED_OR_GONE = 'INS-05';

/** Runs the built CLI's doctor in this folder and returns its findings, or exits 1 when it gives no report. */
function doctorFindings() {
  const run = spawnSync(process.execPath, ['dist/cli.mjs', 'doctor', '--json'], { encoding: 'utf8' });
  if (!run.stdout) {
    exitWith(`check-dogfood: doctor gave no report.\n${run.stderr}\nRun npm run build first.`, 1);
  }
  return JSON.parse(run.stdout).findings;
}

const drift = doctorFindings().filter(({ id, severity }) => severity === 'error' || id === EDITED_OR_GONE);
if (drift.length > 0) {
  const lines = drift.map(
    ({ id, file, problem, fix }) => `${file ?? 'project'}: ${problem} (${id})\n  Try: ${fix}`,
  );
  exitWith(
    `check-dogfood: this repo is not as its kit writes it.\n${lines.join('\n')}\n` +
      'Kit text changes in modules/, src/hooks/ or src/system/, followed by npm run dogfood.',
    1,
  );
}
process.stdout.write('check-dogfood: doctor finds no error, and nobody edited a kit file or block.\n');
