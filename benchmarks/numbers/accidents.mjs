#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { exitWith } from '../../scripts/lib.mjs';
import { countsOf, kitProject, kitVersion, verdictsOf } from './guard-verdicts.mjs';

const USAGE =
  'Usage: node benchmarks/numbers/accidents.mjs --list <file> [--sha256 <sum>] [--kit <folder of a package>] [--lines <file>]';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FIELDS = ['command', 'source', 'date'];

/** Reads a list of `{ command, source, date }` and the SHA-256 of its bytes, which shows that it never changed. */
export function readAccidents(file) {
  const bytes = readFileSync(file);
  const entries = JSON.parse(bytes.toString('utf8'));
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(`${file} must hold at least one entry`);
  }
  for (const [index, entry] of entries.entries()) {
    const field = FIELDS.find((name) => typeof entry?.[name] !== 'string' || entry[name].trim() === '');
    if (field !== undefined) throw new Error(`entry ${index + 1} of ${file} needs a ${field}`);
  }
  return { entries, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/**
 * Judges the command of every accident with a kit and returns the counts, and each entry with its verdict. A project
 * that is ready, as `setup`, needs only the kit's hooks, not its program.
 */
export async function accidents(entries, { kit = ROOT, setup = kitProject(kit) } = {}) {
  const verdicts = await verdictsOf(
    entries.map(({ command }) => command),
    setup,
  );
  return {
    counts: countsOf(verdicts),
    lines: entries.map((entry, index) => ({ ...entry, verdict: verdicts[index] })),
  };
}

function readOptions() {
  try {
    const options = Object.fromEntries(
      ['list', 'sha256', 'kit', 'lines'].map((name) => [name, { type: 'string' }]),
    );
    const { values } = parseArgs({ options });
    if (values.list === undefined) throw new Error('name the list');
    return values;
  } catch (error) {
    return exitWith(`accidents: ${error.message}\n${USAGE}`, 2);
  }
}

// It prints counts alone: which line passes goes only into the file that --lines names.
async function run(options) {
  const { entries, sha256 } = readAccidents(options.list);
  if (options.sha256 !== undefined && options.sha256 !== sha256) {
    throw new Error(`${options.list} has the SHA-256 ${sha256}, not ${options.sha256}, so it was changed`);
  }
  const kit = path.resolve(options.kit ?? ROOT);
  const { counts, lines } = await accidents(entries, { kit });
  if (options.lines !== undefined) writeFileSync(options.lines, `${JSON.stringify(lines, null, 2)}\n`);
  const { total, passes, asks, refused, fixedRule } = counts;
  return [
    `Kit ${kitVersion(kit)}: ${total} commands behind public accidents, SHA-256 of the list ${sha256}.`,
    `${refused} are refused, ${fixedRule} of them only by a fixed rule, ${asks} ask, ${passes} pass.`,
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.stdout.write(`${await run(readOptions())}\n`);
  } catch (error) {
    exitWith(`accidents: ${error.message}`, 1);
  }
}
