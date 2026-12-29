import { describe, expect, it } from 'vitest';
import { runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const FINDING = { file: 'AGENTS.md', line: null, problem: 'the problem.', why: 'the why.', fix: 'the fix.' };

/** Runs the check beside a stand-in CLI whose `doctor --json` prints `stdout`. */
function checkDogfood(stdout: string): RunResult {
  const dir = tempDir();
  const cli = `if (process.argv.slice(2).join(' ') === 'doctor --json') process.stdout.write(${JSON.stringify(stdout)});\n`;
  writeFiles(dir, { 'dist/cli.mjs': cli });
  return runScript('scripts/check-dogfood.mjs', { cwd: dir });
}

const report = (id: string, severity: string): string =>
  JSON.stringify({ findings: [{ ...FINDING, id, severity }] });

describe('check-dogfood', () => {
  it.each([
    ['any error', 'INS-08', 'error'],
    ['a kit file or block edited by hand, which doctor only notes', 'INS-05', 'info'],
    ['a kit file that is gone, which doctor only warns about', 'INS-05', 'warning'],
  ])('fails on %s and prints the fix', (_case, id, severity) => {
    const result = checkDogfood(report(id, severity));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`AGENTS.md: the problem. (${id})`);
    expect(result.stderr).toContain('Try: the fix.');
  });

  it.each(['info', 'warning'])('passes any other finding of severity %s', (severity) => {
    const result = checkDogfood(report('MEM-13', severity));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails when doctor gives no report', () => {
    const result = checkDogfood('');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('doctor gave no report');
  });
});
