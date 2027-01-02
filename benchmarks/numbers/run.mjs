#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { exitWith } from '../../scripts/lib.mjs';
import { terminalText } from './block.mjs';
import { contextRows, movedSinceCount } from './context-counts.mjs';
import { cost } from './cost.mjs';
import { everyday } from './everyday.mjs';
import { accidentRows, typedRows } from './list-rows.mjs';
import { differencesBetween, readResult, resultOf, writeResult } from './result-file.mjs';
import { speed } from './speed.mjs';
import { exampleTrips, ownTrip, publicTrips, tripDifferences, tripRows } from './trips.mjs';

const USAGE = `Usage: npm run numbers -- [--project <folder> | --public] [--out <file>] [--compare <file>]

  --project <folder>  Set up and remove the kit in a copy of your own project. The folder is only read.
  --public            Do it in the public projects of scripts/corpus.json. Downloads them; takes some minutes.
  --mirror <folder>   With --public: take them from a folder that holds each one fetched before, under its name.
  --out <file>        Write the numbers to a file.
  --compare <file>    Fail when a number that is the same on every machine differs from this file.`;
const CLI = path.resolve(import.meta.dirname, '..', '..', 'dist', 'cli.mjs');

const say = (text) => process.stderr.write(`${text}\n`);

function readOptions() {
  try {
    const text = { type: 'string' };
    const flag = { type: 'boolean', default: false };
    const { values } = parseArgs({
      options: {
        project: text,
        public: flag,
        mirror: text,
        out: text,
        compare: text,
        help: { ...flag, short: 'h' },
      },
    });
    if (values.project !== undefined && values.public) throw new Error('--project and --public go alone');
    if (values.mirror !== undefined && !values.public) throw new Error('--mirror goes with --public');
    if (values.project !== undefined && !statSync(values.project, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`${values.project} is not a folder`);
    }
    return values;
  } catch (error) {
    return exitWith(`numbers: ${error.message}\n${USAGE}`, 2);
  }
}

async function everydayRows() {
  const { counts, lines } = await everyday();
  // Only those that the option allows: what the guard itself refuses stays refused.
  const deletes = lines.filter(({ line, verdict }) => verdict === 'fixedRule' && /\brm -rf\b/.test(line));
  return Object.entries({ ...counts, deletes: deletes.length }).map(([name, value]) => ({
    id: `everyday.${name}`,
    value,
    unit: name === 'repositories' ? 'projects' : 'commands',
    exact: true,
  }));
}

// One list after the other, since each already keeps several guards running at once.
async function commandRows() {
  const daily = await everydayRows();
  return [...(await accidentRows()), ...daily, ...typedRows()];
}

function trips(options) {
  if (options.public) return publicTrips(say, options.mirror);
  return options.project === undefined ? exampleTrips() : ownTrip(options.project);
}

/** Measures everything. The times come first and alone, since anything that runs beside them would slow them down. */
async function measure(options) {
  say('1 of 3: how long a check takes');
  const times = await speed(say);
  say('2 of 3: what it costs');
  const costs = [...contextRows(), ...(await cost(say))];
  say('3 of 3: commands behind accidents, everyday commands, and setup and removal');
  const [commands, done] = await Promise.all([commandRows(), trips(options)]);
  return resultOf([...commands, ...tripRows(done), ...costs, ...times], tripDifferences(done));
}

// A foreign file name may hold control characters, which JSON escapes.
const named = ({ project, file, bytes, problem }) =>
  `${project}${file === undefined ? '' : `, ${JSON.stringify(file)}`}: ${problem ?? `bytes that differ: ${bytes}`}`;

async function main(options) {
  const result = await measure(options);
  const { kit, where, differences } = result;
  const lines = [`Version ${kit}, on ${where}`, terminalText(result)];
  if (differences.length > 0) lines.push(['What differs:', ...differences.map(named)].join('\n  '));
  process.stdout.write(`\n${lines.join('\n\n')}\n`);
  if (options.out !== undefined) await writeResult(options.out, result);
  const unlike = options.compare === undefined ? [] : differencesBetween(readResult(options.compare), result);
  if (unlike.length > 0) {
    exitWith(
      `numbers: ${options.compare} is out of date. Measure again and commit it:\n${unlike.join('\n')}`,
      1,
    );
  }
  const moved = options.out === undefined ? [] : movedSinceCount(result.rows);
  if (moved.length > 0) {
    exitWith(
      `numbers: Claude Code must count the tokens again, as benchmarks/README.md says:\n${moved.join('\n')}`,
      1,
    );
  }
  if (result.rows.some(({ value, of }) => of !== undefined && value < of)) {
    exitWith('numbers: not every project could be measured; the reasons are above.', 1);
  }
}

const options = readOptions();
if (options.help) {
  process.stdout.write(`${USAGE}\n`);
} else {
  if (!existsSync(CLI)) exitWith('numbers: dist/cli.mjs is missing. Run npm run build first.', 1);
  try {
    await main(options);
  } catch (error) {
    exitWith(`numbers: ${error.message}`, 1);
  }
}
