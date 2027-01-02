#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { exitWith } from '../../scripts/lib.mjs';
import {
  countsOf,
  fixedRulesOf,
  forEachOf,
  kitProject,
  kitVersion,
  lineVerdict,
} from '../numbers/guard-verdicts.mjs';
import { sha256 } from './lists.mjs';
import { readTypedResult, whyNotCount, writeTypedResult } from './result.mjs';

const USAGE = `Usage: node benchmarks/agent-commands/count.mjs --list <file> --kit <folder of a package>... [--write]

Prints what each kit does with the commands of a list. It reads them as text and runs none.
--write puts the numbers into result.json, and needs the second list and the two versions named there.
The second list is counted once, so before that count it needs --write, and after it --write is refused.`;
const RESULT = path.join(import.meta.dirname, 'result.json');

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        list: { type: 'string' },
        kit: { type: 'string', multiple: true },
        write: { type: 'boolean', default: false },
      },
    });
    if (values.list === undefined || values.kit === undefined) throw new Error('name a list and a kit');
    return values;
  } catch (error) {
    return exitWith(`count: ${error.message}\n${USAGE}`, 2);
  }
}

// The guard's own message quotes the command, which is somebody else's and stays out of the terminal.
async function verdictOn(call, index, setup) {
  try {
    return await lineVerdict(call.command, { ...setup, session: call });
  } catch {
    throw new Error(`the guard gave no answer to command ${index + 1} of the list`);
  }
}

/** What a person meets with one kit: each command counts once, as left alone, asked about or blocked. */
async function countWith(kit, list) {
  const { hooksDir, project } = kitProject(kit);
  const setup = { hooksDir, project, rules: fixedRulesOf(project) };
  const verdicts = await forEachOf(list, (call, index) => verdictOn(call, index, setup));
  const { passes, asks, refused, fixedRule } = countsOf(verdicts);
  const guardSha256 = sha256(readFileSync(path.join(hooksDir, 'guard-bash.mjs')));
  return { version: kitVersion(kit), guardSha256, passes, asks, refused, fixedRule };
}

async function run({ list: file, kit, write }) {
  const text = readFileSync(file);
  const folders = kit.map((folder) => path.resolve(folder));
  const result = readTypedResult(RESULT);
  const why = whyNotCount(result, { sha256: sha256(text), versions: folders.map(kitVersion), write });
  if (why !== undefined) throw new Error(why);
  const list = JSON.parse(text.toString('utf8'));
  const kits = [];
  for (const folder of folders) kits.push(await countWith(folder, list));
  if (write) {
    await writeTypedResult(RESULT, { ...result, date: new Date().toISOString().slice(0, 10), kits });
  }
  return kits.map(
    ({ version, passes, asks, refused, fixedRule }) =>
      `${version}: of ${list.length} commands ${passes} pass, ${asks} ask, ${refused} are refused, ` +
      `${fixedRule} of them only by a fixed rule.`,
  );
}

const options = readOptions();
try {
  process.stdout.write(`${(await run(options)).join('\n')}\n`);
} catch (error) {
  exitWith(`count: ${error.message}`, 1);
}
