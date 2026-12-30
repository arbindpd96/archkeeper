import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MACOS_JOBS, whyMacosIsRequired } from '../scripts/macos-rules.mjs';
import { REPO_ROOT, tempDir, withEnv, writeFiles } from './helpers.js';

const readWorkflow = (name: string): string =>
  readFileSync(path.join(REPO_ROOT, '.github/workflows', name), 'utf8');

/** The jobs of a workflow by id, each with its own text. */
function jobsOf(workflow: string): Map<string, string> {
  const [, body = ''] = workflow.split('\njobs:\n');
  return new Map(
    body
      .split(/^ {2}(?=[\w-]+:$)/m)
      .slice(1)
      .map((text): [string, string] => [text.slice(0, text.indexOf(':')), text]),
  );
}

const JOBS = jobsOf(readWorkflow('ci.yml'));
const NIGHTLY = readWorkflow('macos-nightly.yml');
const GATE = JOBS.get('ci-ok') ?? '';
const NEEDED = [...GATE.matchAll(/^ {6}- ([\w-]+)$/gm)].map(([, job = '']) => job);
const PULL_REQUEST_JOBS = NEEDED.filter((job) =>
  JOBS.get(job)?.includes("\n    if: github.event_name == 'pull_request'\n"),
);
const INTEL = 'macos-26-intel';
const macosCall = (machine: string): string => `
    uses: ./.github/workflows/platforms.yml
    with:
      targets: '[{ "os": "${machine}", "node": 24 }]'
      smoke-os: '["${machine}"]'
`;

/** Runs the gate's own script, as `shell: node {0}` does, on each needed job's result: success unless given. */
function gate(
  event: string,
  mode: string,
  results: Record<string, string> = {},
): { status: number | null; stdout: string } {
  const script = /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(GATE)?.[1]?.replace(/^ {10}/gm, '') ?? '';
  const needs = Object.fromEntries(
    NEEDED.map((job) => [
      job,
      { result: results[job] ?? 'success', outputs: job === 'macos-mode' ? { mode } : {} },
    ]),
  );
  const dir = tempDir();
  writeFiles(dir, { gate: script });
  return spawnSync(process.execPath, [path.join(dir, 'gate')], {
    encoding: 'utf8',
    env: withEnv({ NEEDS: JSON.stringify(needs), EVENT: event }),
  });
}

const skipped = (jobs: readonly string[]): Record<string, string> =>
  Object.fromEntries(jobs.map((job) => [job, 'skipped']));

// Each kind of run with the jobs it skips when all is well.
const RUNS = [
  { run: 'a normal pull request', event: 'pull_request', mode: 'when-available', skips: ['macos'] },
  { run: 'a release pull request', event: 'pull_request', mode: 'required', skips: ['macos-wait'] },
  { run: 'a push', event: 'push', mode: 'required', skips: [...PULL_REQUEST_JOBS, 'macos-wait'] },
];

describe('the CI passed gate', () => {
  it('always runs and needs every other job, except the macOS jobs that macos-wait judges', () => {
    const judged = [...JOBS.keys()].filter((job) => job !== 'ci-ok' && job !== 'macos-when-available');
    expect(NEEDED.toSorted()).toEqual(judged.toSorted());
    expect(GATE).toContain('\n    if: always()\n');
  });

  it('knows the four pull request jobs', () => {
    expect(PULL_REQUEST_JOBS).toHaveLength(4);
  });

  it.each(RUNS)('passes $run that skips exactly the jobs it may', ({ event, mode, skips }) => {
    expect(gate(event, mode, skipped(skips)).status).toBe(0);
  });

  it.each(RUNS)('fails $run when any other job skips', ({ event, mode, skips }) => {
    for (const job of NEEDED.filter((needed) => !skips.includes(needed))) {
      const ran = gate(event, mode, skipped([...skips, job]));
      expect(ran.status, job).toBe(1);
      expect(ran.stdout).toContain(`FAIL ${job}: skipped\n`);
    }
  });

  it.each(['abandoned', 'cancelled', 'failure', '', 'unheard-of'])(
    'fails every kind of run when a job it needs ends in "%s"',
    (result) => {
      for (const { event, mode, skips } of RUNS) {
        for (const job of ['platforms', mode === 'required' ? 'macos' : 'macos-wait']) {
          const ran = gate(event, mode, { ...skipped(skips), [job]: result });
          expect(ran.status, `${event} ${mode} ${job}`).toBe(1);
          expect(ran.stdout).toContain(`FAIL ${job}: ${result}\n`);
        }
      }
    },
  );

  it.each([
    ['push', 'when-available'],
    ['push', 'draft'],
    ['pull_request', ''],
    ['pull_request', 'unheard-of'],
  ])('fails without macOS on the event %s with the mode "%s"', (event, mode) => {
    expect(gate(event, mode, skipped(['macos'])).stdout).toContain('FAIL macos: skipped\n');
  });

  it('never passes a draft, and says in one line what to do', () => {
    for (const results of [skipped(['macos', 'macos-wait']), {}]) {
      const { status, stdout } = gate('pull_request', 'draft', results);
      expect(status).toBe(1);
      expect(stdout).not.toContain('FAIL');
      expect(stdout.match(/^::error .*$/gm)).toEqual([
        '::error title=This is a draft::This pull request is a draft, so no macOS tests ran. Mark it as ready for review to run them.',
      ]);
    }
  });

  it('still names the job that failed on a draft', () => {
    const { status, stdout } = gate('pull_request', 'draft', {
      ...skipped(['macos', 'macos-wait']),
      quality: 'failure',
    });
    expect(status).toBe(1);
    expect(stdout).toContain('FAIL quality: failure\n');
    expect(stdout.match(/^::error /gm)).toHaveLength(2);
  });

  it.each(RUNS)('says nothing of a draft on $run', ({ event, mode, skips }) => {
    expect(gate(event, mode, skipped(skips)).stdout).not.toContain('draft');
  });
});

describe('a draft marked as ready for review', () => {
  it('starts a new run, as a new, changed or reopened pull request does', () => {
    expect(readWorkflow('ci.yml')).toContain(
      '\n  pull_request:\n    types: [opened, synchronize, reopened, ready_for_review]\n',
    );
  });
});

describe('the macOS mode', () => {
  const job = JOBS.get('macos-mode') ?? '';

  it('comes from macos-mode.mjs alone, which compares with main even when the pull request targets another branch', () => {
    expect(job).toContain('\n    outputs:\n      mode: ${{ steps.mode.outputs.mode }}\n');
    expect(job).toContain('\n          fetch-depth: 0\n');
    expect(job).toContain(`
        id: mode
        env:
          HEAD_SHA: \${{ github.event.pull_request.head.sha }}
          PR_DRAFT: \${{ github.event.pull_request.draft }}
        run: node scripts/macos-mode.mjs origin/main "$HEAD_SHA"
`);
    expect(job.match(/\brun:/g)).toHaveLength(1);
  });

  it('is required for a change to any script the macOS gate runs or imports', () => {
    const scripts = new Set(readWorkflow('ci.yml').match(/scripts\/macos-[\w-]+\.mjs/g));
    for (const script of scripts) {
      const source = readFileSync(path.join(REPO_ROOT, script), 'utf8');
      for (const [, name = ''] of source.matchAll(/ from '\.\/([^']+)'/g)) scripts.add(`scripts/${name}`);
    }
    expect([...scripts]).toContain('scripts/macos-rules.mjs');
    for (const script of scripts) {
      const reason = whyMacosIsRequired({ files: [script], versionBefore: '0.1.0', versionAfter: '0.1.0' });
      expect(reason, script).toContain(script);
    }
  });
});

describe('the macOS jobs', () => {
  it('run the full set on Intel in CI and a release', () => {
    expect(JOBS.get('macos')).toContain(macosCall(INTEL));
    expect(JOBS.get('macos-when-available')).toContain(macosCall(INTEL));
    expect(jobsOf(readWorkflow('release.yml')).get('macos')).toContain(macosCall(INTEL));
  });

  it('run the full set on Apple chips in the nightly run, the only one that does', () => {
    expect(jobsOf(NIGHTLY).get('macos')).toContain(macosCall('macos-latest'));
  });

  it.each([
    ['macos', 'required'],
    ['macos-when-available', 'when-available'],
    ['macos-wait', 'when-available'],
  ])('run in one mode only, so none does on a draft: %s', (job, mode) => {
    const conditions = JOBS.get(job)?.match(/^ {4}if: .*$/gm);
    expect(conditions).toEqual([`    if: needs.macos-mode.outputs.mode == '${mode}'`]);
  });

  it('are the jobs of platforms.yml that macos-rules.mjs names', () => {
    const names = [...jobsOf(readWorkflow('platforms.yml')).values()].map((job) =>
      (/^ {4}name: (.+)$/m.exec(job)?.[1] ?? '')
        .replace('${{ matrix.os }}', INTEL)
        .replace('${{ matrix.node }}', '24'),
    );
    expect(names.toSorted()).toEqual([...MACOS_JOBS].toSorted());
  });

  it('are waited for under the name the calling job has', () => {
    const name = /^ {4}name: (.+)$/m.exec(JOBS.get('macos-when-available') ?? '')?.[1] ?? 'no name';
    expect(JOBS.get('macos-wait')).toContain(`run: node scripts/macos-wait.mjs '${name}' 15\n`);
  });

  it('are judged with the rights to read the jobs and what GitHub wrote on them, and no others', () => {
    const rights =
      '    permissions:\n      contents: read\n      actions: read\n      checks: read\n    steps:\n';
    expect(JOBS.get('macos-wait')).toContain(rights);
  });

  it('never hide a failure from the run', () => {
    for (const name of ['ci.yml', 'platforms.yml', 'macos-nightly.yml']) {
      expect(readWorkflow(name)).not.toContain('continue-on-error');
    }
  });

  it('turn the nightly run red unless they all passed, with read access only', () => {
    const tested = jobsOf(NIGHTLY).get('tested') ?? '';
    expect(NIGHTLY).toContain('\n  schedule:\n');
    expect(NIGHTLY).toContain('\npermissions:\n  contents: read\n');
    expect(NIGHTLY).not.toMatch(/: write|secrets/);
    expect(tested).toContain('\n    if: always()\n    needs: macos\n');
    expect(tested).toContain('if [ "$RESULT" != success ]; then');
    expect(tested).toContain('exit 1');
  });
});
