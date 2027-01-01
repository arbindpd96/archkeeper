#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { BRAND } from '../src/core/brand.ts';
import { EDITED_FILE, MEMORY_FILE, PROJECT_FILES, SAMPLES } from './hook-samples.mjs';
import { exitWith, isolatedGitEnv, reportTable } from './lib.mjs';

const USAGE = 'Usage: node scripts/hook-latency.mjs [<root>] [--gate] [--runs <n>]';
const GIT_IDENTITY = ['-c', 'user.name=latency', '-c', 'user.email=latency@example.invalid'];
// A commit starts maintenance in the background, which can disturb the timings and deleting the project.
const NO_MAINTENANCE = ['-c', 'maintenance.auto=false'];

/** Reads the command line: the repository root, whether to gate on the budget, and the runs per payload. */
function readOptions() {
  try {
    const { values, positionals } = parseArgs({
      options: { gate: { type: 'boolean', default: false }, runs: { type: 'string', default: '20' } },
      allowPositionals: true,
    });
    const runs = Number(values.runs);
    if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs takes a positive whole number');
    return { root: path.resolve(positionals[0] ?? '.'), gate: values.gate, runs };
  } catch (error) {
    return exitWith(`hook-latency: ${error.message}\n${USAGE}`, 2);
  }
}

/** Reads `hookLatency.p95Ms` from budgets.json, or exits naming it. */
function readBudget(root) {
  try {
    const budget = JSON.parse(readFileSync(path.join(root, 'budgets.json'), 'utf8')).hookLatency?.p95Ms;
    if (typeof budget === 'number' && Number.isFinite(budget) && budget >= 0) return budget;
  } catch (error) {
    return exitWith(`hook-latency: cannot read budgets.json: ${error.message}`, 1);
  }
  return exitWith(
    'hook-latency: budgets.json needs a non-negative number for hookLatency.p95Ms (ADR-0017).',
    1,
  );
}

/** Runs git in the throwaway project with no user or system config, so none of their hooks or templates run. */
function projectGit(work, dir, args) {
  const run = spawnSync('git', [...GIT_IDENTITY, ...NO_MAINTENANCE, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: isolatedGitEnv(path.join(work, 'gitconfig')),
  });
  if (run.status !== 0) {
    exitWith(`hook-latency: git ${args[0]} failed in the timing project: ${run.stderr}`, 1);
  }
}

/**
 * A throwaway git repository the hooks run in: an active feature's memory, and the file the guard-secrets sample
 * edits, committed and then changed after the memory, so the hooks that read git status time a real one.
 */
function project(work) {
  const dir = path.join(work, 'project');
  writeFileSync(path.join(work, 'gitconfig'), '');
  const lines = Array.from({ length: 2_000 }, (_, index) => `// line ${index}`);
  for (const [file, text] of Object.entries({ ...PROJECT_FILES, [EDITED_FILE]: `${lines.join('\n')}\n` })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  projectGit(work, dir, ['init', '-q', '-b', 'main']);
  projectGit(work, dir, ['add', '-A']);
  projectGit(work, dir, ['commit', '-q', '-m', 'start']);
  // A folder the map does not name, so session-start's stale check makes its ls-tree call too.
  mkdirSync(path.join(dir, 'src/billing'));
  writeFileSync(path.join(dir, 'src/billing/total.ts'), 'export {};\n');
  projectGit(work, dir, ['add', '-A']);
  projectGit(work, dir, ['commit', '-q', '-m', 'billing']);
  const hourAgo = new Date(Date.now() - 3_600_000);
  utimesSync(path.join(dir, MEMORY_FILE), hourAgo, hourAgo);
  appendFileSync(path.join(dir, EDITED_FILE), '// changed\n');
  return dir;
}

/** A second timing project whose config sets no stop-check command, so stop-check returns before it reads git. */
function unsetProject(work) {
  const dir = path.join(work, 'unset');
  mkdirSync(path.join(dir, BRAND.stateDir), { recursive: true });
  writeFileSync(path.join(dir, BRAND.stateDir, 'config.json'), `${JSON.stringify({ preset: 'full' })}\n`);
  return dir;
}

/** Times one run of a hook answering a payload on stdin, the way Claude Code runs it, in milliseconds. */
function timeRun(hook, payload, dir) {
  const start = performance.now();
  const run = spawnSync(process.execPath, [hook], {
    cwd: dir,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    timeout: 15_000,
  });
  const elapsed = performance.now() - start;
  if (run.status !== 0) {
    exitWith(`hook-latency: ${path.basename(hook)} exited ${run.status}: ${run.stderr}`, 1);
  }
  return elapsed;
}

/** The value at quantile `q` of sorted times. */
const quantile = (times, q) => times[Math.min(times.length - 1, Math.ceil(q * times.length) - 1)];

/** Times every sample of a hook `runs` times after one warm-up run, each in its timing project, returning p50 and p95. */
function measure(hook, samples, projects, runs) {
  const timed = (sample) =>
    'project' in sample
      ? timeRun(hook, sample.payload, projects[sample.project])
      : timeRun(hook, sample, projects.main);
  timed(samples[0]);
  const times = samples.flatMap((sample) => Array.from({ length: runs }, () => timed(sample)));
  times.sort((a, b) => a - b);
  return { p50: quantile(times, 0.5), p95: quantile(times, 0.95) };
}

const options = readOptions();
const budget = readBudget(options.root);
const hooksDir = path.join(options.root, 'dist', 'hooks');
if (!existsSync(hooksDir)) exitWith('hook-latency: dist/hooks/ is missing. Run npm run build first.', 1);
const hooks = readdirSync(hooksDir)
  .filter((file) => file.endsWith('.mjs'))
  .sort();
const unsampled = hooks
  .map((file) => path.basename(file, '.mjs'))
  .filter((name) => !Object.hasOwn(SAMPLES, name));
if (unsampled.length > 0) {
  exitWith(`hook-latency: add sample payloads for ${unsampled.join(', ')} to SAMPLES.`, 1);
}

const work = mkdtempSync(path.join(tmpdir(), 'hook-latency-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
const projects = { main: project(work), unset: unsetProject(work) };
const rows = [];
const problems = [];
for (const file of hooks) {
  const name = path.basename(file, '.mjs');
  const { p50, p95 } = measure(path.join(hooksDir, file), SAMPLES[name], projects, options.runs);
  rows.push([name, `${p50.toFixed(1)} ms`, `${p95.toFixed(1)} ms`, `${budget} ms`]);
  if (p95 > budget) problems.push(`${name} has a p95 of ${p95.toFixed(1)} ms, over its ${budget} ms.`);
}
const where = `${process.platform}, Node.js ${process.versions.node}`;
const footer = options.gate ? `Gated on ${where}.` : `Reported, not gated, on ${where}.`;
reportTable('Hook latency', ['Hook', 'p50', 'p95', 'Budget (p95)'], rows, footer);
if (options.gate && problems.length > 0) {
  exitWith(`Hook latency over budget (ADR-0015, ADR-0017):\n${problems.join('\n')}`, 1);
}
