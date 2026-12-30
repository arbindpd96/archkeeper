import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { realTemp, REPO_ROOT, runScript, type RunResult, writeFiles } from '../helpers.js';
import { keepYours } from './upgrade-edits.js';

const SCRIPT = 'scripts/live-acceptance.mjs';
const MEMORY = 'docs/features/greeting/MEMORY.md';
const CLASH = '.claude/skills/adr/SKILL.md';

/** Runs the kit under test as `npx` finds it in the project, and gives its exit code. */
function kit(project: string, ...args: string[]): number | null {
  const bin = path.join(project, 'node_modules', BRAND.npmName, 'dist/cli.mjs');
  return spawnSync(process.execPath, [bin, ...args], { cwd: project }).status;
}

/** Runs the script with a stand-in for npm, so nothing is downloaded, and finds both projects in what it printed. */
function prepare(): { result: RunResult; live: string; broken: string } {
  const folder = realTemp();
  const npm = path.join(REPO_ROOT, 'test/e2e/fixtures/npm-cli.cjs');
  const env = { npm_execpath: npm, TMPDIR: folder, TEMP: folder, TMP: folder };
  const result = runScript(SCRIPT, { env, timeoutMs: 120_000 });
  expect(result).toMatchObject({ status: 0, stderr: '' });
  const live = /cd "(.+)" && npx \S+ update/.exec(result.stdout)?.[1] ?? '';
  return { result, live, broken: `${live} broken` };
}

/** The boxes that `--finish` leaves blank. */
function blankAfter(project: string): string[] {
  const { stdout } = runScript(SCRIPT, { args: ['--finish', path.dirname(project)] });
  expect(stdout).toContain('hooks');
  return stdout.split('\n').filter((line) => line.startsWith('- [ ]'));
}

describe('live-acceptance (#44)', () => {
  it('prepares an old project that waits for its update, and a new one with broken memory files', () => {
    const { result, live, broken } = prepare();
    expect(result.stdout).toContain('\n  /new-feature greeting\n');
    expect(readFileSync(path.join(path.dirname(live), 'sitting.txt'), 'utf8')).toBe(result.stdout);
    expect(readFileSync(path.join(live, 'live-checks.md'), 'utf8')).toContain('# Live checks');
    expect(existsSync(path.join(live, BRAND.hookDir, 'proof-stop.mjs'))).toBe(false);
    expect(readFileSync(path.join(broken, 'CLAUDE.md'), 'utf8')).toContain('@docs/live/index.md');
    expect(readFileSync(path.join(broken, 'AGENTS.md'), 'utf8')).toContain('the user agreed');
    const { scripts } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(result.stdout.includes('npm run live-permissions')).toBe('live-permissions' in scripts);
  });

  it('finishes with a blank box for each step nobody did, and with none after a whole sitting', () => {
    const { live, broken } = prepare();
    expect(blankAfter(live).map((line) => line.slice(6))).toEqual([
      'the update brought the nine hooks of full',
      'nothing of the update still waits',
      '/new-feature made the memory',
      'fix wrote after a backup, and so did its undo',
      'the undo gave every byte back',
    ]);
    expect(kit(live, 'update', '--yes')).toBe(2);
    expect(blankAfter(live).join('\n')).toContain('left no conflict');
    keepYours(live, [CLASH]);
    expect(kit(live, 'init', '--yes', '--stop-check')).toBe(0);
    writeFiles(live, { [MEMORY]: '# Feature: greeting\n' });
    for (const run of ['fix', 'undo']) mkdirSync(path.join(broken, BRAND.stateDir, 'local/backup', run));
    expect(blankAfter(live)).toEqual([]);
    writeFiles(broken, { 'AGENTS.md': 'Changed.\n' });
    expect(blankAfter(live)).toEqual(['- [ ] the undo gave every byte back']);
  });

  it('refuses a folder it did not prepare', () => {
    const result = runScript(SCRIPT, { args: ['--finish', realTemp()] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is not a folder this script prepared');
  });

  it('replaces only the Next step of the greeting feature', () => {
    const project = realTemp();
    writeFiles(project, {
      [MEMORY]: '## Goal\n\nWave.\n\n## Next step\n\nOld.\n\n## Open questions\n\n- a\n',
    });
    expect(runScript(SCRIPT, { args: ['--next-step'], cwd: project }).status).toBe(0);
    expect(readFileSync(path.join(project, MEMORY), 'utf8')).toMatch(
      /^## Goal\n\nWave\.\n\n## Next step\n\nTeach .+\n\n## Open questions\n\n- a\n$/,
    );
  });

  it('says to start the feature first when there is none', () => {
    const result = runScript(SCRIPT, { args: ['--next-step'], cwd: realTemp() });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Run /new-feature greeting first');
  });
});
