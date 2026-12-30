#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { BRAND } from '../src/core/brand.ts';
import { fetchRepository } from './corpus-fetch.mjs';
import { exitWith } from './lib.mjs';

const USAGE =
  'Usage: node scripts/corpus.mjs [--only <name>]... [--reports <folder>] [--keep <new folder>] [--list <file>] [--mirror <folder>] [--cli <file>]';
const ROOT = path.resolve(import.meta.dirname, '..');
const LIMITS = [
  'fetchMb',
  'fetchSeconds',
  'files',
  'checkoutMb',
  'doctorSeconds',
  'targetSeconds',
  'slowSeconds',
  'unchecked',
];
const PATTERNS = {
  name: /^[a-z\d][a-z\d-]*$/,
  address: /^https:\/\/github\.com\/[\w-]+\/[\w-][\w.-]*$/,
  commit: /^[\da-f]{40}$/,
  licence: /^[\w.-]+$/,
  why: /\S/,
};
const CHECK_ID = /^[A-Z]{2,8}-\d{1,3}$/;
const SEVERITIES = ['error', 'warn', 'info'];
// All that doctor and the git it starts need; a token or key of the job is in none of them.
const PASSED_ON = /^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR)$/i;
const REPORT_BYTES = 64_000_000;

/** Reads the command line, or exits with usage. */
function readOptions() {
  try {
    return parseArgs({
      options: {
        only: { type: 'string', multiple: true, default: [] },
        reports: { type: 'string' },
        keep: { type: 'string' },
        list: { type: 'string', default: path.join(ROOT, 'scripts', 'corpus.json') },
        mirror: { type: 'string' },
        cli: { type: 'string', default: path.join(ROOT, 'dist', 'cli.mjs') },
      },
    }).values;
  } catch (error) {
    return exitWith(`corpus: ${error.message}\n${USAGE}`, 2);
  }
}

/** Says what is wrong with the list, or returns undefined. */
function listProblem({ limits, repositories }) {
  const limit = LIMITS.find((name) => !(typeof limits?.[name] === 'number' && limits[name] > 0));
  if (limit !== undefined) return `limits.${limit} must be a number above 0`;
  if (!Array.isArray(repositories) || repositories.length === 0) return 'repositories must name at least one';
  for (const [index, repository] of repositories.entries()) {
    const field = Object.keys(PATTERNS).find((key) => {
      const value = repository?.[key];
      return typeof value !== 'string' || !PATTERNS[key].test(value);
    });
    if (field !== undefined) return `repositories[${index}].${field} must match ${PATTERNS[field]}`;
  }
  const names = repositories.map(({ name }) => name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  return twice === undefined ? undefined : `two repositories are named ${twice}`;
}

/** Reads the list and keeps the repositories asked for, or exits saying what is wrong with it. */
function readList({ list, only }) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(list, 'utf8'));
  } catch (error) {
    return exitWith(`corpus: cannot read ${list}: ${error.message}`, 2);
  }
  const problem = listProblem(parsed ?? {});
  if (problem !== undefined) return exitWith(`corpus: ${list}: ${problem}.`, 2);
  const known = parsed.repositories.map(({ name }) => name);
  const unknown = only.find((name) => !known.includes(name));
  if (unknown !== undefined) return exitWith(`corpus: ${list} names no repository ${unknown}.`, 2);
  const wanted = parsed.repositories.filter(({ name }) => only.length === 0 || only.includes(name));
  return { limits: parsed.limits, repositories: wanted };
}

/** Runs doctor on a project under Node.js's permission model, which refuses it every write, with a home of its own. */
function runDoctor(cli, { project, home, limits }) {
  const kept = Object.entries(process.env).filter(([name]) => PASSED_ON.test(name));
  const readOnly = ['--no-warnings', '--permission', '--allow-fs-read=*', '--allow-child-process'];
  const started = performance.now();
  const run = spawnSync(process.execPath, [...readOnly, cli, 'doctor', '--json', '--cwd', project], {
    cwd: home,
    env: { ...Object.fromEntries(kept), HOME: home, USERPROFILE: home },
    encoding: 'utf8',
    maxBuffer: REPORT_BYTES,
    timeout: limits.doctorSeconds * 1000,
    killSignal: 'SIGKILL',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { ...run, seconds: (performance.now() - started) / 1000 };
}

/** The findings of the one JSON line doctor prints, or undefined when it is not a report that fits the exit code. */
function findingsOf({ status, stdout }) {
  try {
    const { command, findings, exitCode } = JSON.parse(stdout);
    const isReport = command === 'doctor' && exitCode === status && Array.isArray(findings);
    const areKnown = isReport && findings.every((found) => SEVERITIES.includes(found?.severity));
    return areKnown && findings.every(({ id }) => CHECK_ID.test(id)) ? findings : undefined;
  } catch {
    return undefined;
  }
}

/** Judges one run of doctor by its exit and time alone, so that no text of a repository reaches the summary. */
function judged(run, limits) {
  const { seconds } = run;
  if (run.error?.code === 'ETIMEDOUT') {
    return { result: 'slow', detail: `stopped after ${limits.doctorSeconds} s`, seconds, findings: [] };
  }
  const findings = findingsOf(run);
  if (findings === undefined) {
    const end = run.error?.code ?? run.signal ?? `exit ${run.status}`;
    return { result: 'crash', detail: `${end}, no report`, seconds, findings: [] };
  }
  if (seconds > limits.slowSeconds) {
    return { result: 'slow', detail: `over ${limits.slowSeconds} s`, seconds, findings };
  }
  const detail = seconds > limits.targetSeconds ? `over the target of ${limits.targetSeconds} s` : '';
  return { result: 'ok', detail, seconds, findings };
}

/** Whether a project has the kit's state or hooks, so that doctor would check an install, or refuse a broken one. */
const isSetUp = (project) =>
  [BRAND.stateDir, BRAND.hookDir].some(
    (folder) => lstatSync(path.join(project, folder), { throwIfNoEntry: false }) !== undefined,
  );

const unchecked = (detail) => ({ result: 'not checked', detail, findings: [] });

async function checkIn(project, repository, { limits, cli, mirror, reports, home }) {
  const { name } = repository;
  const address = mirror === undefined ? repository.address : pathToFileURL(path.resolve(mirror, name)).href;
  const problem = await fetchRepository({ ...repository, address }, { project, home, limits });
  if (problem !== undefined) return unchecked(problem);
  if (isSetUp(project)) return unchecked('it is set up with the kit, so doctor would run hooks');
  const run = runDoctor(cli, { project, home, limits });
  if (reports !== undefined) {
    writeFileSync(path.join(reports, `${name}.json`), run.stdout ?? '');
    writeFileSync(path.join(reports, `${name}.stderr.txt`), run.stderr ?? '');
  }
  return judged(run, limits);
}

/** Makes the folder the repositories go into: the new one `--keep` names, else one that is deleted at the end. */
function workFolder(keep) {
  if (keep === undefined) {
    const work = mkdtempSync(path.join(tmpdir(), 'corpus-'));
    process.on('exit', () => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
    return work;
  }
  if (existsSync(keep)) return exitWith(`corpus: ${keep} is there already. Name a new folder for --keep.`, 2);
  mkdirSync(keep, { recursive: true });
  return path.resolve(keep);
}

/** Fetches one repository, runs doctor on it and, without `--keep`, deletes it; an error never stops the others. */
async function checkRepository(repository, setup) {
  const { name } = repository;
  const project = path.join(setup.work, name);
  try {
    return { name, ...(await checkIn(project, repository, setup)) };
  } catch (error) {
    return { name, ...unchecked(`this script failed on it (${error.code ?? error.name})`) };
  } finally {
    if (setup.keep === undefined) rmSync(project, { recursive: true, force: true, maxRetries: 5 });
  }
}

const row = (cells) => `| ${cells.join(' | ')} |`;
const countOf = (findings, severity) => findings.filter((found) => found.severity === severity).length;

const HEADER = [
  '### doctor on public repositories',
  '',
  row(['Repository', 'Result', 'Seconds', 'Errors', 'Warnings', 'Notes']),
  row(['---', '---', '---:', '---:', '---:', '---:']),
];

/** How one repository ended. */
function outcomeRow({ name, result, detail, seconds, findings }) {
  const counts = SEVERITIES.map((severity) => countOf(findings, severity));
  return row([name, detail === '' ? result : `${result}: ${detail}`, seconds?.toFixed(1) ?? '', ...counts]);
}

/** How often each check spoke and in how many repositories. */
function checkLines(outcomes) {
  const all = outcomes.flatMap(({ name, findings }) => findings.map((found) => ({ ...found, name })));
  const ids = [...new Set(all.map(({ id }) => id))].sort();
  const checks = ids.map((id) => {
    const found = all.filter((finding) => finding.id === id);
    const counts = SEVERITIES.map((severity) => countOf(found, severity));
    return row([id, ...counts, new Set(found.map(({ name }) => name)).size]);
  });
  return [
    '',
    row(['Check', 'Errors', 'Warnings', 'Notes', 'Repositories']),
    row(['---', '---:', '---:', '---:', '---:']),
    ...checks,
    '',
    'To read the findings of one: `npm run build`, then ' +
      '`node scripts/corpus.mjs --only <name> --reports <folder>`. Never report them to the project.',
  ];
}

/** Prints lines, to the job's summary too, at once: a job that is stopped halfway keeps what it has found. */
function print(lines) {
  const text = `${lines.join('\n')}\n`;
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

const options = readOptions();
const { limits, repositories } = readList(options);
const cli = path.resolve(options.cli);
if (!existsSync(cli)) exitWith(`corpus: ${cli} is not there. Run npm run build first.`, 2);
const work = workFolder(options.keep);
if (options.reports !== undefined) mkdirSync(options.reports, { recursive: true });
// No repository can take this name, since none in the list starts with a dot.
const home = path.join(work, '.home');
mkdirSync(home);

const outcomes = [];
print(HEADER);
for (const repository of repositories) {
  const outcome = await checkRepository(repository, { ...options, limits, cli, work, home });
  process.stderr.write(`corpus: ${outcome.name}: ${outcome.result}\n`);
  print([outcomeRow(outcome)]);
  outcomes.push(outcome);
}
print(checkLines(outcomes));

const failed = outcomes.filter(({ result }) => result === 'crash' || result === 'slow');
if (failed.length > 0) exitWith(`corpus: doctor failed on ${failed.map(({ name }) => name).join(', ')}.`, 1);
const left = outcomes.filter(({ result }) => result === 'not checked').length;
if (left === outcomes.length || left > limits.unchecked) {
  exitWith(
    `corpus: ${left} of ${outcomes.length} not checked. Look at the network and the pinned commits.`,
    1,
  );
}
