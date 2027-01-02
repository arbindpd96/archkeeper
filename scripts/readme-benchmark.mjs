#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readTypedResult } from '../benchmarks/agent-commands/result.mjs';
import { readmeBlock, withBlock } from '../benchmarks/numbers/block.mjs';
import { movedSinceCount } from '../benchmarks/numbers/context-counts.mjs';
import { readResult } from '../benchmarks/numbers/result-file.mjs';
import { exitWith } from './lib.mjs';

const USAGE = 'Usage: node scripts/readme-benchmark.mjs --write | --check [<root>]';
const RESULT = 'benchmarks/results/numbers.json';
const TYPED = 'benchmarks/agent-commands/result.json';
const PREVIEW = 'benchmarks/results/readme-block.md';

/** The first line in which two texts differ, for a message that says where to look. */
function firstDifference(stands, should) {
  const wanted = should.split('\n');
  const lines = stands.split('\n');
  const index = wanted.findIndex((line, at) => line !== lines[at]);
  const at = index === -1 ? wanted.length : index;
  return `line ${at + 1}\n  stands: ${lines[at] ?? '(nothing)'}\n  should: ${wanted[at] ?? '(nothing)'}`;
}

// The result file changes only for a release, so this stops nobody else's change.
function releaseResult(root) {
  const result = readResult(path.join(root, RESULT));
  const moved = movedSinceCount(result.rows);
  if (moved.length === 0) return result;
  throw new Error(
    `Claude Code must count the tokens again, as benchmarks/README.md says:\n${moved.join('\n')}`,
  );
}

/** The two files that show the numbers, each as it stands and as the result files make it. */
function shownIn(root) {
  const typed = path.join(root, TYPED);
  const block = readmeBlock(releaseResult(root), existsSync(typed) ? readTypedResult(typed) : undefined);
  const preview = path.join(root, PREVIEW);
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
  const filled = withBlock(readme, block);
  return [
    {
      file: PREVIEW,
      stands: existsSync(preview) ? readFileSync(preview, 'utf8').replaceAll('\r\n', '\n') : '',
      should: `${block}\n`,
    },
    ...(filled === undefined ? [] : [{ file: 'README.md', stands: readme, should: filled }]),
  ];
}

const [mode, root = '.'] = process.argv.slice(2);
if (!['--write', '--check'].includes(mode)) exitWith(USAGE, 2);
try {
  const stale = shownIn(path.resolve(root)).filter(({ stands, should }) => stands !== should);
  if (mode === '--write') {
    for (const { file, should } of stale) writeFileSync(path.join(root, file), should);
  } else if (stale.length > 0) {
    const places = stale.map(({ file, stands, should }) => `${file}, ${firstDifference(stands, should)}`);
    exitWith(
      `readme-benchmark: a number is not the one in ${RESULT} or ${TYPED}.\n${places.join('\n')}\n` +
        'Run node scripts/readme-benchmark.mjs --write, and change no number by hand.',
      1,
    );
  }
} catch (error) {
  exitWith(`readme-benchmark: ${error.message}`, 1);
}
