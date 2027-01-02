#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { exitWith } from '../../scripts/lib.mjs';
import { commandsIn, withoutDoubles } from './commands.mjs';
import { drawList, listText, poolOf, poolText, sha256 } from './lists.mjs';
import { sessionFiles } from './session-files.mjs';

const USAGE = `Usage: node benchmarks/agent-commands/draw.mjs --sources <file> --out <folder>

Fetches the sessions that the sources file pins, about 500 files, and writes first-list.json and second-list.json.
The file is the one whose SHA-256 stands in lists.json. The folder must lie outside this repository: the lists hold
other people's commands.`;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const LISTS = path.join(import.meta.dirname, 'lists.json');

const say = (text) => process.stderr.write(`${text}\n`);

function readOptions() {
  try {
    const { values } = parseArgs({ options: { out: { type: 'string' }, sources: { type: 'string' } } });
    if (values.out === undefined) throw new Error('name the folder');
    const out = path.resolve(values.out);
    const fromRoot = path.relative(ROOT, out);
    if (!fromRoot.startsWith('..') && !path.isAbsolute(fromRoot)) {
      throw new Error(`${out} lies inside this repository`);
    }
    if (values.sources === undefined || !existsSync(values.sources)) {
      throw new Error('name the file that pins the sources');
    }
    return { out, sources: values.sources };
  } catch (error) {
    return exitWith(`draw: ${error.message}\n${USAGE}`, 2);
  }
}

function sourcesIn(file, expected) {
  const text = readFileSync(file, 'utf8');
  if (sha256(text) !== expected) throw new Error(`${file} is not the file whose SHA-256 lists.json names`);
  return JSON.parse(text);
}

function callsOf(project, options) {
  const { all, files, read } = sessionFiles(project, options);
  const found = files.map((file) => commandsIn(read(file), file));
  const calls = withoutDoubles(found.flatMap((one) => one.calls));
  const unreadable = found.reduce((sum, one) => sum + one.unreadable, 0);
  say(
    `${project.repo}: ${files.length} of ${all} files, ${calls.length} calls, ${unreadable} unreadable rows`,
  );
  return { repo: project.repo, calls };
}

/** Writes a text, and fails when it is not the one whose SHA-256 the rule names. */
function keep(file, text, expected) {
  writeFileSync(file, text);
  const sum = sha256(text);
  if (sum !== expected) throw new Error(`${file} has the SHA-256 ${sum}, and lists.json names ${expected}`);
  say(`${file}: as in lists.json, ${sum}`);
}

function draw({ out, sources }) {
  const lists = JSON.parse(readFileSync(LISTS, 'utf8'));
  const { size, sessionFiles: limit, pool: wholePool, first, second } = lists;
  const projects = sourcesIn(sources, lists.sources.sha256);
  const repositories = path.join(out, 'repositories');
  mkdirSync(repositories, { recursive: true });
  const pool = poolOf(projects.map((project) => callsOf(project, { repositories, limit })));
  keep(path.join(out, 'pool.json'), poolText(pool), wholePool.sha256);
  const firstList = drawList(pool, { size });
  keep(path.join(out, 'first-list.json'), listText(firstList), first.sha256);
  const without = new Set([...firstList.map(({ command }) => sha256(command)), ...second.leftOut]);
  keep(path.join(out, 'second-list.json'), listText(drawList(pool, { size, without })), second.sha256);
}

const options = readOptions();
try {
  draw(options);
} catch (error) {
  exitWith(`draw: ${error.message}`, 1);
}
