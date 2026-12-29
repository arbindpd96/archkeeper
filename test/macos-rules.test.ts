import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { judgeMacosJobs, MACOS_JOBS, type ListedJob } from '../scripts/macos-rules.mjs';
import { commitFiles, runScript, tempDir, tempRepo, writeFiles, type RunResult } from './helpers.js';

const CALLER = 'macOS when available';
const PACKAGE = (version: string): string => `${JSON.stringify({ name: 'fixture-kit', version })}\n`;
const PASSED = { status: 'completed', conclusion: 'success', runner_id: 7, steps: [{}] };
const NO_MACHINE = { status: 'completed', conclusion: 'cancelled', runner_id: 0, steps: [] };
const QUEUED = { status: 'queued', conclusion: null, runner_id: 0, steps: [] };
const RUNNING = { status: 'in_progress', conclusion: null, runner_id: 7, steps: [{}] };

/** Judges a run whose first macOS job is `first` and whose others passed. */
function stateWith(first: Omit<ListedJob, 'name'>, timeUp: boolean): string {
  const jobs = MACOS_JOBS.map((name, index) => ({
    ...(index === 0 ? first : PASSED),
    name: `${CALLER} / ${name}`,
  }));
  return judgeMacosJobs(jobs, { caller: CALLER, timeUp }).state;
}

function modeOf(files: Record<string, string>, env: NodeJS.ProcessEnv = {}): string {
  const repo = tempRepo({ 'package.json': PACKAGE('0.1.0'), 'src/a.ts': 'export const a = 1;\n' });
  const head = commitFiles(repo, files, { message: 'chore(release): v9.9.9' });
  const output = path.join(tempDir(), 'output');
  const result = runScript('scripts/macos-mode.mjs', {
    args: ['main~1', head],
    cwd: repo,
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: output, ...env },
  });
  expect(result.stderr).toBe('');
  return readFileSync(output, 'utf8');
}

describe('macos-mode', () => {
  it('lets a pull request off that changes neither the version nor the workflows, whatever its commit title says', () => {
    expect(modeOf({ 'src/a.ts': 'export const a = 2;\n' })).toBe('mode=when-available\n');
    expect(modeOf({ 'package.json': `${PACKAGE('0.1.0')}\n` })).toBe('mode=when-available\n');
  });

  it('requires macOS for a version change, which every release makes', () => {
    expect(modeOf({ 'package.json': PACKAGE('0.2.0-rc.0') })).toBe('mode=required\n');
  });

  it.each([
    '.github/workflows/ci.yml',
    '.github/workflows/platforms.yml',
    '.github/workflows/release.yml',
    'scripts/macos-rules.mjs',
  ])('requires macOS for a change to %s', (file) => {
    expect(modeOf({ [file]: 'changed\n' })).toBe('mode=required\n');
  });

  it.each(['push', 'workflow_dispatch', ''])('requires macOS on the event "%s"', (event) => {
    expect(modeOf({ 'src/a.ts': 'export {};\n' }, { GITHUB_EVENT_NAME: event })).toBe('mode=required\n');
  });

  it('decides nothing when it cannot compare the commits, so the gate fails', () => {
    const output = path.join(tempDir(), 'output');
    const result = runScript('scripts/macos-mode.mjs', {
      args: ['main', 'missing'],
      cwd: tempRepo({ 'package.json': PACKAGE('0.1.0') }),
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: output },
    });
    expect(result.status).toBe(2);
    expect(() => readFileSync(output)).toThrow('ENOENT');
  });
});

/** Runs macos-wait with no minutes to wait and GitHub's answer replaced by `first` and two passed jobs. */
function waitWith(first: Omit<ListedJob, 'name'>): RunResult & { summary: string } {
  const jobs = MACOS_JOBS.map((name, index) => ({
    ...(index === 0 ? first : PASSED),
    name: `${CALLER} / ${name}`,
  }));
  const dir = tempDir();
  const wanted = 'https://api.example.test/repos/owner/kit/actions/runs/42/jobs?per_page=100';
  writeFiles(dir, {
    'summary.md': '',
    'fetch.mjs': `globalThis.fetch = async (url, { headers }) => {
  const known = url === '${wanted}' && headers.authorization === 'Bearer fixture';
  return new Response(JSON.stringify({ jobs: known ? ${JSON.stringify(jobs)} : [] }));
};\n`,
  });
  const result = runScript('scripts/macos-wait.mjs', {
    args: [CALLER, '0'],
    env: {
      NODE_OPTIONS: `--import=${pathToFileURL(path.join(dir, 'fetch.mjs')).href}`,
      GH_TOKEN: 'fixture',
      GITHUB_API_URL: 'https://api.example.test',
      GITHUB_REPOSITORY: 'owner/kit',
      GITHUB_RUN_ID: '42',
      GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'),
    },
  });
  return { ...result, summary: readFileSync(path.join(dir, 'summary.md'), 'utf8') };
}

describe('macos-wait', () => {
  it('passes without a warning when every macOS job passed', () => {
    expect(waitWith(PASSED)).toMatchObject({ status: 0, stderr: '', summary: '' });
  });

  it.each([NO_MACHINE, QUEUED])('passes a job without a machine and names it in a warning', (job) => {
    const result = waitWith(job);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('::warning title=Not tested on macOS::');
    expect(result.summary).toContain(`GitHub had no machine: ${MACOS_JOBS[0] ?? ''}.`);
  });

  it('fails when a macOS job ran and failed', () => {
    const result = waitWith({ ...PASSED, conclusion: 'failure' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`fail ${MACOS_JOBS[0] ?? ''}: failure\n`);
  });

  it('refuses to start without its arguments and token', () => {
    expect(runScript('scripts/macos-wait.mjs', { env: { GH_TOKEN: '' } }).status).toBe(2);
  });
});

describe('judgeMacosJobs', () => {
  it('passes when every macOS job passed', () => {
    expect(stateWith(PASSED, false)).toBe('pass');
  });

  it('excuses a job that was cancelled without a machine, and one still queued once the time is up', () => {
    expect(stateWith(NO_MACHINE, false)).toBe('pass');
    expect(stateWith(QUEUED, false)).toBe('wait');
    expect(stateWith(QUEUED, true)).toBe('pass');
  });

  it('waits for a job that has started, however late it is', () => {
    expect(stateWith(RUNNING, true)).toBe('wait');
  });

  it.each(['failure', 'timed_out', 'cancelled', 'skipped', 'unheard-of'])(
    'fails when a job got a machine and ended in "%s"',
    (conclusion) => {
      expect(stateWith({ ...PASSED, conclusion }, false)).toBe('fail');
      expect(stateWith({ ...PASSED, conclusion }, true)).toBe('fail');
    },
  );

  it.each(['failure', 'skipped', 'startup_failure'])(
    'excuses only a cancelled job, not one that ended in "%s" without a machine',
    (conclusion) => {
      expect(stateWith({ ...NO_MACHINE, conclusion }, true)).toBe('fail');
    },
  );

  it('fails at once on a failure while another job waits', () => {
    const jobs = MACOS_JOBS.map((name, index) => ({
      ...(index === 0 ? { ...PASSED, conclusion: 'failure' } : QUEUED),
      name: `${CALLER} / ${name}`,
    }));
    expect(judgeMacosJobs(jobs, { caller: CALLER, timeUp: false }).state).toBe('fail');
  });

  it('waits for a job missing from the run, then fails, so a renamed job is not excused', () => {
    expect(judgeMacosJobs([], { caller: CALLER, timeUp: false }).state).toBe('wait');
    expect(judgeMacosJobs([], { caller: CALLER, timeUp: true }).state).toBe('fail');
  });
});
