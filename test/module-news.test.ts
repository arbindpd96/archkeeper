import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { KIT, runInit, runModules, runUpdate } from './init-helpers.js';
import { npxLine } from '../src/core/command-words.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, edit, LOCK, read, reportOf } from './update-helpers.js';

const NEWER = { version: '9.9.9' };
const HEADING = 'New with this update:';
const aboutOf = (id: string): string => KIT.modules.get(id)?.manifest.description ?? '';

/** A project whose lock was written before the named modules existed. */
async function projectBefore(...ids: string[]): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  edit(dir, LOCK, (text) => {
    const lock = JSON.parse(text) as { modules: string[] };
    return `${JSON.stringify({ ...lock, modules: lock.modules.filter((id) => !ids.includes(id)) }, null, 2)}\n`;
  });
  return dir;
}

describe('the modules that are new with an update', () => {
  it('stand above the plan, one line each, with how to turn one off', async () => {
    const { stdout } = await runUpdate(await projectBefore('proof', 'resolve'), ['--dry-run'], NEWER);
    const lines = stdout.split('\n');
    const at = lines.indexOf(HEADING);
    expect(lines.slice(at, at + 4).toSorted()).toEqual(
      [
        HEADING,
        `  proof: ${aboutOf('proof')}`,
        `  resolve: ${aboutOf('resolve')}`,
        `Turn one off with: ${npxLine('parts', 'off', '<id>')}`,
      ].toSorted(),
    );
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(lines.indexOf('Plan:'));
  });

  it('are in --json too, and none once the update is done', async () => {
    const dir = await projectBefore('proof');
    const first = reportOf((await runUpdate(dir, ['--yes', '--json'], NEWER)).stdout);
    expect(first.newModules).toEqual([{ id: 'proof', description: aboutOf('proof') }]);
    const again = await runUpdate(dir, ['--yes', '--json'], NEWER);
    expect(reportOf(again.stdout).newModules).toEqual([]);
  });

  it('are none without a new version, nor with --restore', async () => {
    const dir = await projectBefore('proof');
    expect((await runUpdate(dir, ['--dry-run'])).stdout).not.toContain(HEADING);
    expect((await runUpdate(dir, ['--restore', 'CLAUDE.md', '--yes'], NEWER)).stdout).not.toContain(HEADING);
  });

  it('leave out the one the user is turning on, and one the user turned off', async () => {
    const dir = await projectBefore('proof', 'resolve', 'stop-check');
    edit(dir, CONFIG, (text) => {
      const config = JSON.parse(text) as { modules: { remove: string[] } };
      return JSON.stringify({ ...config, modules: { ...config.modules, remove: ['resolve'] } });
    });
    const { stdout } = await runModules(dir, ['enable', 'duplicate-check', '--dry-run', '--json'], NEWER);
    const ids = reportOf(stdout).newModules.map(({ id }) => id);
    expect(ids).toContain('proof');
    expect(ids).not.toContain('duplicate-check');
    expect(ids).not.toContain('resolve');
  });
});

describe('modules enable for a module that stays off', () => {
  const PYTHON = { 'pyproject.toml': '[project]\nname = "app"\nversion = "1.0.0"\n' };

  it.each([
    ['format-on-edit', { 'package.json': '{ "name": "app" }\n' }, 'it needs prettier, biome or ruff'],
    ['nextjs-rules', PYTHON, 'it needs TypeScript/JavaScript'],
  ])('ends with it and why, for %s', async (id, files, reason) => {
    const dir = tempDir();
    writeFiles(dir, files);
    await runInit(dir, ['--yes']);
    const dry = (await runModules(dir, ['enable', id, '--dry-run'])).stdout.trimEnd().split('\n');
    expect(dry.at(-1)).toContain(`${id} stays off: ${reason}`);
    for (const start of ['Done.', 'Nothing to change']) {
      const { code, stdout } = await runModules(dir, ['enable', id, '--yes']);
      const lines = stdout.trimEnd().split('\n');
      expect(code).toBe(0);
      expect(lines.some((line) => line.startsWith(start))).toBe(true);
      expect(lines.at(-2)).toContain(`${id} stays off: ${reason}`);
      expect(lines.at(-1)).toContain('Your choice is saved');
      expect(lines.at(-1)).toContain(`${npxLine('parts', 'off', id)}.`);
    }
    const config = JSON.parse(read(dir, CONFIG)) as { modules: { add: string[] } };
    expect(config.modules.add).toContain(id);
  });

  it('says so to a person before it asks, and once only with --yes', async () => {
    const dir = tempDir();
    await runInit(dir, ['--yes']);
    const words = ['on', 'format-on-edit'];
    const asked = await runModules(dir, words, { interactive: true, answers: ['no'] });
    expect(asked.code).toBe(1);
    expect(asked.transcript.replaceAll(/\s+/gu, ' ')).toMatch(
      /format-on-edit stays off for now: it needs prettier[^?]*Yes saves your choice until the project has that\. \[\? Turn format-on-edit on\?/u,
    );
    const yes = await runModules(dir, [...words, '--yes'], { interactive: true });
    expect(yes.stdout.split('stays off for now')).toHaveLength(2);
  });

  it('turns it on with the first update after the project has what it needs', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'package.json': '{ "name": "app" }\n' });
    await runInit(dir, ['--yes', '--preset', 'small']);
    await runModules(dir, ['enable', 'format-on-edit', '--yes']);
    writeFiles(dir, {
      'package.json':
        '{ "name": "app", "devDependencies": { "prettier": "^3.0.0", "typescript": "^5.0.0" } }\n',
    });
    await runUpdate(dir, ['--yes']);
    const hook = path.posix.join(TEST_BRAND.hookDir, 'format-on-edit.mjs');
    expect(read(dir, hook)).not.toBe('');
  });

  it('says nothing of the kind for a module it turns on, nor in update', async () => {
    const dir = tempDir();
    await runInit(dir, ['--yes', '--modules=-knowledge']);
    expect((await runModules(dir, ['enable', 'knowledge', '--yes'])).stdout).not.toContain('stays off');
    expect((await runUpdate(dir, ['--yes'])).stdout).not.toContain('stays off');
  });
});
