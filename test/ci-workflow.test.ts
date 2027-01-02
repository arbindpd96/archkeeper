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
      test-targets: >-
        [{ "os": "${machine}", "node": 24, "part": "1/3" }, { "os": "${machine}", "node": 24, "part": "2/3" },
        { "os": "${machine}", "node": 24, "part": "3/3" }]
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

interface Target {
  os: string;
  node: number;
  part?: string;
  ripgrep?: boolean;
}

/** A list of machines that a job of ci.yml passes to platforms.yml, on one line or several. */
function targetsOf(job: string, input: string): Target[] {
  const list = new RegExp(`^ {6}${input}: (?:>-\\n((?: {8}.*\\n)+)|'(.*)'$)`, 'm').exec(JOBS.get(job) ?? '');
  const targets = JSON.parse(list?.[1] ?? list?.[2] ?? '[]') as (Target | string)[];
  return targets.map((target) => (typeof target === 'string' ? { os: target, node: 24 } : target));
}

/** The names GitHub gives the jobs of platforms.yml when a job of ci.yml calls it. */
function calledJobs(caller: string): string[] {
  return [...jobsOf(readWorkflow('platforms.yml')).values()].flatMap((job) => {
    const name = /^ {4}name: (.+)$/m.exec(job)?.[1] ?? '';
    const input = /fromJSON\(inputs\.([\w-]+)/.exec(job)?.[1] ?? '';
    return targetsOf(caller, input).map(({ os, node, part }) =>
      name
        .replace('${{ matrix.os }}', os)
        .replace('${{ matrix.node }}', String(node))
        .replace("${{ matrix.part && format(', part {0}', matrix.part) }}", part ? `, part ${part}` : ''),
    );
  });
}

const machineOf = ({ os, node }: Target): string => `${os}, Node ${String(node)}`;

/** The parts each machine runs, in order: "1/1" for one that runs all the tests in one job. */
function partsByMachine(targets: readonly Target[]): Map<string, string[]> {
  const parts = new Map<string, string[]>();
  for (const target of targets) {
    const machine = machineOf(target);
    parts.set(machine, [...(parts.get(machine) ?? []), target.part ?? '1/1'].toSorted());
  }
  return parts;
}

describe('the tests in parts', () => {
  const parts = partsByMachine(targetsOf('platforms', 'test-targets'));
  const test = jobsOf(readWorkflow('platforms.yml')).get('test') ?? '';

  it('run on every machine that the end-to-end test runs on', () => {
    const machines = targetsOf('platforms', 'targets').map(machineOf);
    expect(machines).toHaveLength(4);
    expect([...parts.keys()].toSorted()).toEqual(machines.toSorted());
  });

  it('hold every part of a machine exactly once, so no test is left out or runs twice', () => {
    for (const [machine, listed] of parts) {
      const whole = listed.map((_, index) => `${String(index + 1)}/${String(listed.length)}`);
      expect(listed, machine).toEqual(whole);
    }
    expect(Object.fromEntries([...parts].map(([machine, listed]) => [machine, listed.length]))).toEqual({
      'ubuntu-latest, Node 22': 2,
      'ubuntu-latest, Node 24': 2,
      'ubuntu-latest, Node 26': 2,
      'windows-latest, Node 24': 5,
    });
  });

  it('run nowhere else in ci.yml, and with ripgrep in every part on Ubuntu with the Node.js of .nvmrc', () => {
    expect([...JOBS].filter(([, job]) => /\bnpm (?:run )?test\b/.test(job))).toEqual([]);
    const node = Number(readFileSync(path.join(REPO_ROOT, '.nvmrc'), 'utf8'));
    for (const { os, node: version, ripgrep } of targetsOf('platforms', 'test-targets')) {
      expect(ripgrep === true, `${os} ${String(version)}`).toBe(os === 'ubuntu-latest' && version === node);
    }
    expect(test).toContain('\n        if: matrix.ripgrep\n        run: sudo apt-get update && ');
    expect(test).toContain("\n          REQUIRE_RIPGREP: ${{ matrix.ripgrep && '1' || '' }}\n");
  });

  it('are told apart by name, and fall back to the whole for a caller that names no parts', () => {
    expect(test).toContain("${{ matrix.part && format(', part {0}', matrix.part) }})\n");
    expect(test).toContain('\n        include: ${{ fromJSON(inputs.test-targets || inputs.targets) }}\n');
  });

  // On Windows `bash` can be WSL's, not the one GitHub's runner uses.
  it.skipIf(process.platform === 'win32').each([
    ['2/3', 'test -- --shard=2/3'],
    ['', 'test --'],
  ])('hand the part "%s" to vitest', (part, expected) => {
    expect(test).toContain('\n        shell: bash\n        env:\n          PART: ${{ matrix.part }}\n');
    const command = /^ {8}run: (npm test.*)$/m.exec(test)?.[1] ?? '';
    const script = `npm() { echo "$*"; }\n${command}\n`;
    const { stdout } = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: withEnv({ PART: part }) });
    expect(stdout.trim()).toBe(expected);
  });
});

describe('the macOS jobs', () => {
  it('run the full set on Intel in CI and a release, with the tests in three parts', () => {
    expect(JOBS.get('macos')).toContain(macosCall(INTEL));
    expect(JOBS.get('macos-when-available')).toContain(macosCall(INTEL));
    expect(jobsOf(readWorkflow('release.yml')).get('macos')).toContain(macosCall(INTEL));
  });

  it('run the full set on Apple chips in the nightly run, the only one that does, in three parts too', () => {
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

  it('are the jobs that macos-rules.mjs names, every part of the tests too, and no more than GitHub has Macs for', () => {
    expect(calledJobs('macos-when-available').toSorted()).toEqual([...MACOS_JOBS].toSorted());
    expect(MACOS_JOBS).toHaveLength(5);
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

  it('leave the update from 0.1.0 to a Linux job of the nightly run', () => {
    const job = jobsOf(NIGHTLY).get('update-from-first') ?? '';
    expect(job).toContain('\n    uses: ./.github/workflows/platforms.yml\n');
    expect(job).toContain(`
      targets: '[{ "os": "ubuntu-latest", "node": 24 }]'
      test-targets: >-
        [{ "os": "ubuntu-latest", "node": 24, "part": "1/2" }, { "os": "ubuntu-latest", "node": 24, "part": "2/2" }]
`);
    expect(job).toContain('\n      update-from: 0.1.0\n');
  });

  it('test the update from 0.1.0 before a release, whose upgrade job starts from latest', () => {
    const job = jobsOf(readWorkflow('release.yml')).get('macos');
    expect(job).toContain(`\n      smoke-os: '["${INTEL}"]'\n      update-from: 0.1.0\n`);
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
