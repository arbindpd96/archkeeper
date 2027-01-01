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
import { exitWith, isolatedGitEnv } from './lib.mjs';

const USAGE = 'Usage: node scripts/hook-latency.mjs [<root>] [--gate] [--runs <n>]';
const EDITED_FILE = 'src/latency.ts';
const MEMORY_FILE = 'docs/features/latency/MEMORY.md';
// Built at run time, so this script holds no likely secret.
const TOKEN = `ghp_${'a'.repeat(36)}`;
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const GIT_IDENTITY = ['-c', 'user.name=latency', '-c', 'user.email=latency@example.invalid'];
// A commit starts maintenance in the background, which can disturb the timings and deleting the project.
const NO_MAINTENANCE = ['-c', 'maintenance.auto=false'];
const write = (content) => ({ tool_name: 'Write', tool_input: { file_path: 'src/new.ts', content } });
// The tools init records for a TS project; the timing project installs neither.
const RECORDED = { formatters: ['prettier'], linters: ['eslint'] };
// A stop-check command no runner takes, so the check reads git and hashes the change set but starts no test (#38).
const STOP = { 'checks.stop': ['npx', 'vitest', 'run'] };
/** A payload to answer in another timing project, such as one whose config sets no stop-check command. */
const elsewhere = (project, payload) => ({ project, payload });
/** A function that says enough for the duplicate checker to compare it. */
const slug = (name) =>
  `export function ${name}(text) {\n  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');\n}\n`;

const STYLE_FILE = 'src/latency.css';
const STYLES = Array.from(
  { length: 500 },
  (_, index) => `.rule-${index} {\n  color: rgb(${index % 256} 40 90);\n  gap: ${index + 2}px;\n}\n`,
).join('');
const TOKENS = {
  color: { $type: 'color' },
  space: { $type: 'dimension' },
};
for (let index = 0; index < 1_000; index += 1) {
  const components = [(index % 256) / 255, 40 / 255, 90 / 255];
  TOKENS.color[`shade-${index}`] = { $value: { colorSpace: 'srgb', components, alpha: 1 } };
  TOKENS.space[`step-${index}`] = { $value: { value: index + 2, unit: 'px' } };
}

// What each hook answers while it is timed: a common call, one it blocks and the heaviest it accepts.
const SAMPLES = {
  'guard-bash': [
    bash('npm test'),
    bash('git push origin main -f'),
    bash(`rm -${'rf'.repeat(3_900)}; git push --force origin main`),
  ],
  'guard-secrets': [
    write(`export const lines = [\n${'  "plain text",\n'.repeat(500)}];\n`),
    write(`const token = '${TOKEN}';\n`),
    {
      tool_name: 'Edit',
      tool_input: { file_path: EDITED_FILE, old_string: 'line 900', new_string: 'line 9000' },
    },
  ],
  'memory-stop': [{ stop_hook_active: false }, { stop_hook_active: true }],
  'pre-compact': [
    { trigger: 'manual' },
    { trigger: 'auto' },
    { hook_event_name: 'PostCompact', compact_summary: 'The next step is to run the tests. '.repeat(500) },
  ],
  // A stop without the report, one with it and one a Stop hook caused; the first two read git and hash the changes.
  'proof-stop': [
    { stop_hook_active: false, last_assistant_message: 'Done.' },
    { stop_hook_active: false, last_assistant_message: 'What I ran: npm test' },
    { stop_hook_active: true, last_assistant_message: 'Done.' },
  ],
  'session-start': [{ source: 'startup' }, { source: 'compact' }, { source: 'resume' }],
  // A recorded tool that is not installed, a file outside the project and a file no tool takes, so no formatter's
  // own time is timed (ADR-0015).
  'format-on-edit': [
    { tool_name: 'Write', tool_input: { file_path: EDITED_FILE } },
    { tool_name: 'Edit', tool_input: { file_path: '../outside.ts' } },
    { tool_name: 'Edit', tool_input: { file_path: '.gitignore' } },
  ],
  // A second copy of a function, an edit that adds no function, and a file that is not source code (v0.2 M4).
  duplicates: [
    {
      tool_name: 'Write',
      tool_input: { file_path: 'src/post.ts', content: slug('createSlug') },
      tool_response: { type: 'create' },
    },
    { tool_name: 'Edit', tool_input: { file_path: EDITED_FILE, old_string: 'line 1', new_string: 'line 2' } },
    { tool_name: 'Edit', tool_input: { file_path: MEMORY_FILE, old_string: 'a', new_string: 'b' } },
  ],
  // A style sheet of 500 rules whose values are tokens, one without a fixed value, and a file that is no UI file, in a
  // project with 2,000 design tokens (v0.3 M4).
  'design-values': [
    {
      tool_name: 'Write',
      tool_input: { file_path: STYLE_FILE, content: STYLES },
      tool_response: { type: 'create' },
    },
    { tool_name: 'Edit', tool_input: { file_path: STYLE_FILE, old_string: 'a', new_string: 'b' } },
    { tool_name: 'Edit', tool_input: { file_path: EDITED_FILE, old_string: 'line 1', new_string: 'line 2' } },
  ],
  // A command no runner takes, a stop a Stop hook caused, and checks.stop unset: no sample starts a test (ADR-0015).
  'stop-check': [
    { stop_hook_active: false },
    { stop_hook_active: true },
    elsewhere('unset', { stop_hook_active: false }),
  ],
};

// A feature memory at the template's 80-line limit, and a map with an Overview, for the memory hooks to read.
const DECISIONS = Array.from(
  { length: 40 },
  (_, index) => `- 2026-09-${String((index % 28) + 1).padStart(2, '0')}: Decision ${index}. Why: a reason.`,
);
const MEMORY = [
  '# Feature: latency',
  '',
  'Status: in progress | Branch: main',
  '',
  '## Goal',
  '',
  'Time the hooks.',
];
const PROJECT_FILES = {
  '.gitignore': `${BRAND.stateDir}/local/\n`,
  [`${BRAND.stateDir}/config.json`]: `${JSON.stringify({ preset: 'full', options: { 'format-on-edit': RECORDED, 'stop-check': STOP } })}\n`,
  [`${BRAND.stateDir}/local/active-feature`]: 'latency\n',
  [MEMORY_FILE]: [
    ...MEMORY,
    '',
    '## Decisions',
    '',
    ...DECISIONS,
    '',
    '## Next step',
    '',
    'Measure.',
    '',
  ].join('\n'),
  [STYLE_FILE]: STYLES,
  'docs/design/design.tokens.json': `${JSON.stringify(TOKENS, null, 2)}\n`,
  'src/text.ts': slug('slugify'),
  'src/post.ts': slug('createSlug'),
  'docs/architecture.md': `# Map\n\n## Overview\n\n${'The app has layers. '.repeat(200)}\n`,
};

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

/** Prints the table, and appends it to the GitHub job summary when one is available. */
function report(rows, footer) {
  const table = ['| Hook | p50 | p95 | Budget (p95) |', '| --- | --- | --- | --- |', ...rows];
  process.stdout.write(`${table.join('\n')}\n\n${footer}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Hook latency\n\n${table.join('\n')}\n\n${footer}\n`);
  }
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
  rows.push(`| ${name} | ${p50.toFixed(1)} ms | ${p95.toFixed(1)} ms | ${budget} ms |`);
  if (p95 > budget) problems.push(`${name} has a p95 of ${p95.toFixed(1)} ms, over its ${budget} ms.`);
}
const where = `${process.platform}, Node.js ${process.versions.node}`;
report(rows, options.gate ? `Gated on ${where}.` : `Reported, not gated, on ${where}.`);
if (options.gate && problems.length > 0) {
  exitWith(`Hook latency over budget (ADR-0015, ADR-0017):\n${problems.join('\n')}`, 1);
}
