import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

const RUNNING = process.versions.node;
const REJECTS = 'console.error("This needs Node.js 22.17.1"); process.exitCode = 1;';
const RUNS = 'console.log("1.2.3");';

/** Runs the gate in a folder whose built bin is `bin`. */
function gate(bin: string, version: string, expected: string): { status: number | null; stdout: string } {
  const dir = tempDir();
  writeFiles(dir, { 'dist/cli.mjs': bin, 'package.json': '{ "version": "1.2.3" }' });
  const script = path.join(REPO_ROOT, 'scripts/node-gate.mjs');
  return spawnSync(process.execPath, [script, version, expected], { cwd: dir, encoding: 'utf8' });
}

describe('the Node.js gate', () => {
  it.each([
    ['a version the bin rejects', REJECTS, 'reject'],
    ['a version the bin runs on', RUNS, 'run'],
  ])('passes %s', (_name, bin, expected) => {
    expect(gate(bin, RUNNING, expected).status).toBe(0);
    expect(gate(bin, RUNNING.split('.')[0] ?? '', expected).status).toBe(0);
  });

  it.each([
    ['a bin that runs where it must not', RUNS, 'reject', 'did not reject it'],
    ['a bin that fails for another reason', 'process.exitCode = 1;', 'reject', 'did not reject it'],
    ['a bin that rejects what it must run on', REJECTS, 'run', 'did not print 1.2.3'],
    ['a bin that prints another version', 'console.log("1.2.4");', 'run', 'did not print 1.2.3'],
    ['no word on what to expect', RUNS, '', 'must "reject"'],
  ])('fails %s', (_name, bin, expected, problem) => {
    const { status, stdout } = gate(bin, RUNNING, expected);
    expect(status).toBe(1);
    expect(stdout).toContain(problem);
  });

  it.each(['18', '2'])('fails another Node.js than the step asked for, such as %s', (version) => {
    const { status, stdout } = gate(REJECTS, version, 'reject');
    expect(status).toBe(1);
    expect(stdout).toContain(`this is Node.js ${RUNNING}`);
  });
});
