import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, tempDir, withEnv, writeFiles } from './helpers.js';

const WORKFLOW = readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
const [, BODY = ''] = WORKFLOW.split('\njobs:\n');
const JOBS = new Map(
  BODY.split(/^ {2}(?=[\w-]+:$)/m)
    .slice(1)
    .map((text): [string, string] => [text.slice(0, text.indexOf(':')), text]),
);
const GATE = JOBS.get('ci-ok') ?? '';
const NEEDED = [...GATE.matchAll(/^ {6}- ([\w-]+)$/gm)].map(([, job = '']) => job);
const PULL_REQUEST_JOBS = NEEDED.filter((job) =>
  JOBS.get(job)?.includes("\n    if: github.event_name == 'pull_request'\n"),
);

/** Runs the gate's own script, as `shell: node {0}` does, on each needed job's result: success unless given. */
function gate(
  event: string,
  results: Record<string, string> = {},
): { status: number | null; stdout: string } {
  const script = /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(GATE)?.[1]?.replace(/^ {10}/gm, '') ?? '';
  const needs = Object.fromEntries(
    NEEDED.map((job) => [job, { result: results[job] ?? 'success', outputs: {} }]),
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

describe('the CI passed gate', () => {
  it('needs every other job and always runs', () => {
    expect(NEEDED.toSorted()).toEqual([...JOBS.keys()].filter((job) => job !== 'ci-ok').toSorted());
    expect(GATE).toContain('\n    if: always()\n');
  });

  it('sees a job whose name holds a digit, so one left out of the needs cannot go unnoticed', () => {
    expect([...JOBS.keys()]).toContain('e2e');
    expect(NEEDED).toContain('e2e');
  });

  it('passes when every job succeeds, or when a push skips exactly the pull request jobs', () => {
    expect(PULL_REQUEST_JOBS).toHaveLength(4);
    expect(gate('pull_request').status).toBe(0);
    expect(gate('push', skipped(PULL_REQUEST_JOBS)).status).toBe(0);
  });

  it.each(['abandoned', 'cancelled', 'failure', 'skipped', '', 'unheard-of'])(
    'fails when the tests end in "%s"',
    (result) => {
      for (const event of ['pull_request', 'push']) {
        const ran = gate(event, { test: result });
        expect(ran.status).toBe(1);
        expect(ran.stdout).toContain(`FAIL test: ${result}\n`);
      }
    },
  );

  it.each(PULL_REQUEST_JOBS)('fails when a pull request skips %s', (job) => {
    expect(gate('pull_request', skipped([job])).status).toBe(1);
  });

  it.each(NEEDED.filter((job) => !PULL_REQUEST_JOBS.includes(job)))('fails when a push skips %s', (job) => {
    const ran = gate('push', skipped([job]));
    expect(ran.status).toBe(1);
    expect(ran.stdout).toContain(`FAIL ${job}: skipped\n`);
  });
});
