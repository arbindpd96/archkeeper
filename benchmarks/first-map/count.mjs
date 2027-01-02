#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { fetchRepository } from '../../scripts/corpus-fetch.mjs';
import { exitWith, isolatedGitEnv } from '../../scripts/lib.mjs';
import '../../scripts/ts-resolve.mjs';
import { marksOf, placesOf, rowsOfMap, verdictOn } from './rules.mjs';

const { detectStack } = await import('../../src/core/detect.ts');
const { mapValues } = await import('../../src/core/map-seed.ts');
const { mapView, projectView } = await import('../../src/cli/project-view.ts');

const USAGE = `Usage: node benchmarks/first-map/count.mjs [--mirror <folder>] [--write | --check]

Counts what the first map of this version says about the public projects of scripts/corpus.json. Runs nothing of them.
  --mirror <folder>  Read them in a folder that holds each one at its pinned commit, under its name. Else it downloads them.
  --write            Write the result to result.json.
  --check            Fail when the result differs from result.json.`;
const HERE = import.meta.dirname;
const RESULT = path.join(HERE, 'result.json');
const read = (file) => JSON.parse(readFileSync(path.resolve(HERE, file), 'utf8'));
const { limits, repositories } = read('../../scripts/corpus.json');
const COMMITS = new Map(read('commits.json').map(({ project, commits }) => [project, commits]));
const FOLDERS = read('folders.json');

function readOptions() {
  try {
    const flag = { type: 'boolean', default: false };
    const { values } = parseArgs({ options: { mirror: { type: 'string' }, write: flag, check: flag } });
    if (values.write && values.check) throw new Error('--write and --check go alone');
    return values;
  } catch (error) {
    return exitWith(`first-map: ${error.message}\n${USAGE}`, 2);
  }
}

const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    env: isolatedGitEnv(),
    maxBuffer: 256 * 1024 * 1024,
  });

/** What the map says about one project: its marks, and the purpose of each folder it names. */
function mapOf({ name, commit }, dir) {
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  if (head !== commit) throw new Error(`${name} is at ${head}, not at its pinned commit ${commit}`);
  const tracked = git(dir, 'ls-files', '-z').split('\0').filter(Boolean);
  const root = realpathSync(dir);
  const { layout } = mapValues(detectStack(projectView(root)), mapView(root), tracked).map;
  const rows = rowsOfMap(layout);
  const marks = marksOf(
    COMMITS.get(name),
    rows.map(({ folder }) => folder),
    tracked,
  );
  return { name, marks, purposes: new Map(rows.map(({ folder, purpose }) => [folder, purpose])) };
}

async function fetched(repository, work) {
  const project = path.join(work, repository.name);
  const problem = await fetchRepository(repository, { project, home: path.join(work, '.home'), limits });
  if (problem !== undefined) throw new Error(`${repository.name}: ${problem}`);
  try {
    return mapOf(repository, project);
  } finally {
    rmSync(project, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function mapsOf(mirror) {
  if (mirror !== undefined) return repositories.map((one) => mapOf(one, path.resolve(mirror, one.name)));
  const work = mkdtempSync(path.join(tmpdir(), 'bench-first-map-'));
  mkdirSync(path.join(work, '.home'));
  const maps = [];
  try {
    for (const repository of repositories) maps.push(await fetched(repository, work));
    return maps;
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

function purposesOf(maps, manifest) {
  const written = new Map(maps.map(({ name, purposes }) => [name, purposes]));
  const counts = {};
  for (const one of FOLDERS.filter((folder) => folder.manifest === manifest)) {
    const verdict = verdictOn(one, written.get(one.project).get(one.folder));
    counts[verdict] = (counts[verdict] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort());
}

function resultOf(maps) {
  const rows = maps.flatMap(({ purposes }) => [...purposes.values()]);
  return {
    places: placesOf(maps.map(({ marks }) => marks)),
    rows: { all: rows.length, withPurpose: rows.filter(Boolean).length },
    purposes: { withManifest: purposesOf(maps, true), withoutManifest: purposesOf(maps, false) },
    marks: Object.fromEntries(maps.map(({ name, marks }) => [name, marks])),
  };
}

const { mirror, write, check } = readOptions();
try {
  const config = await resolveConfig(RESULT);
  const text = await format(JSON.stringify(resultOf(await mapsOf(mirror))), { ...config, parser: 'json' });
  process.stdout.write(text);
  if (write) writeFileSync(RESULT, text);
  if (check && readFileSync(RESULT, 'utf8').replaceAll('\r\n', '\n') !== text) {
    exitWith('first-map: result.json holds other numbers. Look at what changed, then use --write.', 1);
  }
} catch (error) {
  exitWith(`first-map: ${error.message}`, 1);
}
