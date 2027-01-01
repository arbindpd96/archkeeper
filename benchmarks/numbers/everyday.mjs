#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { exitWith } from '../../scripts/lib.mjs';
import { countsOf, kitProject, kitVersion, verdictsOf } from './guard-verdicts.mjs';

const USAGE = `Usage: node benchmarks/numbers/everyday.mjs [--kit <folder of a package>] [--lines <file>]
       node benchmarks/numbers/everyday.mjs --extract <folder of fetched repositories>`;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CORPUS = path.join(ROOT, 'scripts', 'corpus.json');
const LIST = path.join(import.meta.dirname, 'lists', 'everyday.json');
const NOT_READ = new Set(['.git', 'node_modules']);

const byText = (a, b) => (a < b ? -1 : Number(a > b));

/** Every `package.json` under a folder, outside `node_modules`; links are not followed. */
function manifestsIn(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return NOT_READ.has(entry.name) ? [] : manifestsIn(file);
    return entry.isFile() && entry.name === 'package.json' ? [file] : [];
  });
}

/** The script lines of one manifest, or undefined when it is no JSON, as some test files are on purpose. */
function scriptsIn(file) {
  try {
    const scripts = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))?.scripts ?? {};
    return Object.values(scripts).filter((line) => typeof line === 'string' && line.trim() !== '');
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

function linesOf(folder, { name, address, commit, licence }) {
  const project = path.join(folder, name);
  const head = readFileSync(path.join(project, '.git', 'HEAD'), 'utf8').trim();
  if (head !== commit) throw new Error(`${project} is at ${head}, and the list pins ${commit}`);
  const manifests = manifestsIn(project).map(scriptsIn);
  const lines = [...new Set(manifests.flatMap((scripts) => scripts ?? []))].sort(byText);
  const unreadable = manifests.filter((scripts) => scripts === undefined).length;
  return { name, address, commit, licence, manifests: manifests.length, unreadable, lines };
}

/** Draws the list from the repositories fetched into `folder`, each in a folder of its name at its pinned commit. */
export function extractList(folder, repositories) {
  return { repositories: repositories.map((repository) => linesOf(folder, repository)) };
}

/** Reads the stored list. */
export function storedList() {
  return JSON.parse(readFileSync(LIST, 'utf8'));
}

/** Judges every line of the list with a kit and returns the counts, and each line with its repository and verdict. */
export async function everyday({ kit = ROOT, list = storedList() } = {}) {
  const lines = list.repositories.flatMap(({ name, lines: own }) => own.map((line) => ({ name, line })));
  const verdicts = await verdictsOf(
    lines.map(({ line }) => line),
    kitProject(kit),
  );
  return {
    counts: {
      ...countsOf(verdicts),
      repositories: list.repositories.filter(({ lines: own }) => own.length > 0).length,
    },
    lines: lines.map((entry, index) => ({ ...entry, verdict: verdicts[index] })),
  };
}

function readOptions() {
  try {
    const options = { kit: { type: 'string' }, lines: { type: 'string' }, extract: { type: 'string' } };
    return parseArgs({ options }).values;
  } catch (error) {
    return exitWith(`everyday: ${error.message}\n${USAGE}`, 2);
  }
}

async function run(options) {
  if (options.extract !== undefined) {
    const { repositories } = JSON.parse(readFileSync(CORPUS, 'utf8'));
    const list = extractList(path.resolve(options.extract), repositories);
    const style = await resolveConfig(LIST);
    writeFileSync(LIST, await format(JSON.stringify(list), { ...style, filepath: LIST }));
    return `everyday: ${list.repositories.flatMap(({ lines }) => lines).length} lines written to ${LIST}.`;
  }
  const kit = path.resolve(options.kit ?? ROOT);
  const { counts, lines } = await everyday({ kit });
  if (options.lines !== undefined) writeFileSync(options.lines, `${JSON.stringify(lines, null, 2)}\n`);
  const { total, passes, asks, refused, fixedRule, repositories } = counts;
  return [
    `Kit ${kitVersion(kit)}: ${total} script lines of ${repositories} public repositories.`,
    `${passes} pass, ${asks} ask, ${refused} are refused, ${fixedRule} of them only by a fixed rule.`,
    'A fixed rule counts where a command in the line starts with its words: our reading of how Claude Code applies it.',
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.stdout.write(`${await run(readOptions())}\n`);
  } catch (error) {
    exitWith(`everyday: ${error.message}`, 1);
  }
}
