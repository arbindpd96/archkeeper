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

const FAILED = { ...PASSED, conclusion: 'failure' };
// The texts GitHub left on real jobs of this repository.
const NOT_ACQUIRED = {
  ...NO_MACHINE,
  annotations: [
    'The job was not acquired by Runner of type hosted even after multiple attempts',
    'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.',
  ],
};
const BY_SOMEBODY = { ...NO_MACHINE, annotations: ['The run was canceled by @somebody.'] };

type Ending = Omit<ListedJob, 'name' | 'run_attempt'>;

/** The macOS jobs of a run, attempt by attempt: the first job ends as given and the others passed. */
function jobsOf(attempts: readonly Ending[]): ListedJob[] {
  return attempts.flatMap((first, attempt) =>
    MACOS_JOBS.map((name, index) => ({
      ...(index === 0 ? first : PASSED),
      name: `${CALLER} / ${name}`,
      run_attempt: attempt + 1,
    })),
  );
}

/** Judges the newest of a run's attempts. */
function stateAfter(attempts: readonly Ending[], timeUp: boolean): string {
  return judgeMacosJobs(jobsOf(attempts), { caller: CALLER, attempt: attempts.length, timeUp }).state;
}

const stateWith = (first: Ending, timeUp: boolean): string => stateAfter([first], timeUp);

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
    '.github/workflows/macos-nightly.yml',
    '.github/workflows/release.yml',
    'scripts/lib.mjs',
    'scripts/macos-mode.mjs',
    'scripts/macos-rules.mjs',
    'scripts/macos-wait.mjs',
    'scripts/check-release.mjs',
    'scripts/pack-release.mjs',
    'scripts/previous-release.mjs',
    'scripts/pull-request.mjs',
    'scripts/tight-tarball.mjs',
    'test/parts-by-time.ts',
    'vitest.config.ts',
  ])('requires macOS for a change to %s', (file) => {
    expect(modeOf({ [file]: 'changed\n' })).toBe('mode=required\n');
  });

  it.each(['push', 'workflow_dispatch', ''])('requires macOS on the event "%s"', (event) => {
    expect(modeOf({ 'src/a.ts': 'export {};\n' }, { GITHUB_EVENT_NAME: event })).toBe('mode=required\n');
  });

  it('asks for no Mac on a draft, whatever it changes', () => {
    for (const files of [{ 'src/a.ts': 'export {};\n' }, { '.github/workflows/ci.yml': 'changed\n' }]) {
      expect(modeOf(files, { PR_DRAFT: 'true' })).toBe('mode=draft\n');
    }
  });

  it.each(['false', '', 'TRUE', '1', 'true '])('takes PR_DRAFT="%s" for no draft', (draft) => {
    expect(modeOf({ 'src/a.ts': 'export {};\n' }, { PR_DRAFT: draft })).toBe('mode=when-available\n');
    expect(modeOf({ 'package.json': PACKAGE('0.2.0') }, { PR_DRAFT: draft })).toBe('mode=required\n');
  });

  it.each(['push', 'schedule', 'release'])('knows no draft on the event "%s"', (event) => {
    const env = { GITHUB_EVENT_NAME: event, PR_DRAFT: 'true' };
    expect(modeOf({ 'src/a.ts': 'export {};\n' }, env)).toBe('mode=required\n');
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

/** Runs macos-wait in the newest attempt, with no minutes to wait and `jobs` as GitHub's answer, 100 to a page. */
function waitFor(jobs: readonly ListedJob[], attempt: number): RunResult & { summary: string } {
  const dir = tempDir();
  const wanted = 'https://api.example.test/repos/owner/kit/actions/runs/42/jobs';
  const checks = 'https://api.example.test/repos/owner/kit/check-runs/';
  const listed = jobs.map((job, id) => ({
    ...job,
    annotations: undefined,
    check_run_url: `${checks}${String(id)}`,
  }));
  const notes = jobs.map(({ annotations = [] }) => annotations.map((message) => ({ message })));
  writeFiles(dir, {
    'summary.md': '',
    'fetch.mjs': `const all = ${JSON.stringify(listed)};
const notes = ${JSON.stringify(notes)};
globalThis.fetch = async (address, { headers }) => {
  const url = new URL(address);
  const [, id] = /^\\/repos\\/owner\\/kit\\/check-runs\\/(\\d+)\\/annotations$/.exec(url.pathname) ?? [];
  if (id !== undefined) return new Response(JSON.stringify(notes[id]));
  const known = url.origin + url.pathname === '${wanted}' && headers.authorization === 'Bearer fixture';
  const newest = Math.max(...all.map((job) => job.run_attempt));
  const listed = url.searchParams.get('filter') === 'all' ? all : all.filter((job) => job.run_attempt === newest);
  const start = (Number(url.searchParams.get('page') ?? 1) - 1) * 100;
  const answer = known ? { total_count: listed.length, jobs: listed.slice(start, start + 100) } : { total_count: 0, jobs: [] };
  return new Response(JSON.stringify(answer));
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
      GITHUB_RUN_ATTEMPT: String(attempt),
      GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'),
    },
  });
  return { ...result, summary: readFileSync(path.join(dir, 'summary.md'), 'utf8') };
}

const waitWith = (first: Ending): RunResult & { summary: string } => waitFor(jobsOf([first]), 1);

describe('macos-wait', () => {
  it('passes without a warning when every macOS job passed', () => {
    expect(waitWith(PASSED)).toMatchObject({ status: 0, stderr: '', summary: '' });
  });

  it.each([
    ['GitHub had no machine', NOT_ACQUIRED],
    ['GitHub had no machine, or somebody cancelled it', NO_MACHINE],
    ['still waiting for a machine', QUEUED],
  ])('passes a job without a machine and says in a warning: %s', (why, job) => {
    const result = waitWith(job);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('::warning title=Not tested on macOS::');
    expect(result.summary).toContain(`Not tested on macOS. ${MACOS_JOBS[0] ?? ''}: ${why}. The push`);
  });

  it('fails when somebody cancelled a job that waited for a machine', () => {
    const result = waitWith(BY_SOMEBODY);
    expect(result).toMatchObject({ status: 1, summary: '' });
    expect(result.stdout).toContain(`fail ${MACOS_JOBS[0] ?? ''}: cancelled by somebody`);
    expect(result.stderr).toContain('re-run the failed jobs');
  });

  it('fails when a macOS job ran and failed', () => {
    const result = waitWith({ ...PASSED, conclusion: 'failure' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`fail ${MACOS_JOBS[0] ?? ''}: failure\n`);
  });

  it('fails a re-run without a machine when the job failed in an earlier attempt', () => {
    const result = waitFor(jobsOf([FAILED, NO_MACHINE]), 2);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`fail ${MACOS_JOBS[0] ?? ''}: failure in attempt 1, no machine since\n`);
  });

  it('reads every page of the list, which holds 100 jobs', () => {
    const others = Array.from({ length: 100 }, () => ({ ...PASSED, name: 'Quality gates', run_attempt: 1 }));
    expect(waitFor([...others, ...jobsOf([PASSED])], 1)).toMatchObject({ status: 0, stderr: '' });
  });

  it('refuses to start without its arguments and token', () => {
    expect(runScript('scripts/macos-wait.mjs', { env: { GH_TOKEN: '' } }).status).toBe(2);
  });
});

describe('judgeMacosJobs', () => {
  it('passes when every macOS job passed', () => {
    expect(stateWith(PASSED, false)).toBe('pass');
  });

  it.each(['1/3', '2/3', '3/3'])('judges part %s of the tests by itself', (part) => {
    const name = `Test (macos-26-intel, Node 24, part ${part})`;
    const judge = (ending: Ending | undefined): ReturnType<typeof judgeMacosJobs> => {
      const others = jobsOf([PASSED]).filter((job) => job.name !== `${CALLER} / ${name}`);
      const own = ending === undefined ? [] : [{ ...ending, name: `${CALLER} / ${name}`, run_attempt: 1 }];
      return judgeMacosJobs([...others, ...own], { caller: CALLER, attempt: 1, timeUp: true });
    };
    expect(judge(PASSED).state).toBe('pass');
    expect(judge(FAILED).state).toBe('fail');
    expect(judge(RUNNING).state).toBe('wait');
    expect(judge(undefined).state).toBe('fail');
    const { state, results } = judge(NO_MACHINE);
    expect(state).toBe('pass');
    expect(results.filter(({ verdict }) => verdict !== 'pass').map((result) => result.name)).toEqual([name]);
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
      ...(index === 0 ? FAILED : QUEUED),
      name: `${CALLER} / ${name}`,
      run_attempt: 1,
    }));
    expect(judgeMacosJobs(jobs, { caller: CALLER, attempt: 1, timeUp: false }).state).toBe('fail');
  });

  it('waits for a job missing from this attempt, then fails, so a renamed job is not excused', () => {
    for (const jobs of [[], jobsOf([PASSED])]) {
      expect(judgeMacosJobs(jobs, { caller: CALLER, attempt: 2, timeUp: false }).state).toBe('wait');
      expect(judgeMacosJobs(jobs, { caller: CALLER, attempt: 2, timeUp: true }).state).toBe('fail');
    }
  });

  it('keeps an earlier failure until the job passes on a machine', () => {
    expect(stateAfter([FAILED, NO_MACHINE], false)).toBe('fail');
    expect(stateAfter([FAILED, NO_MACHINE, NO_MACHINE], false)).toBe('fail');
    expect(stateAfter([FAILED, QUEUED], false)).toBe('wait');
    expect(stateAfter([FAILED, QUEUED], true)).toBe('fail');
    expect(stateAfter([FAILED, PASSED], false)).toBe('pass');
    expect(stateAfter([FAILED, PASSED, NO_MACHINE], false)).toBe('pass');
  });

  it('still excuses a job that no attempt found a machine for', () => {
    expect(stateAfter([NO_MACHINE, NO_MACHINE], false)).toBe('pass');
  });

  it('holds a cancellation against this attempt only, since the job never ran', () => {
    expect(stateAfter([NOT_ACQUIRED, BY_SOMEBODY], false)).toBe('fail');
    expect(stateAfter([BY_SOMEBODY, NOT_ACQUIRED], false)).toBe('pass');
    expect(stateAfter([FAILED, BY_SOMEBODY, NOT_ACQUIRED], false)).toBe('fail');
  });
});
