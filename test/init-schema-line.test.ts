import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { CONFIG, edit, LOCK, read } from './update-helpers.js';

const NEWER = { version: '1.1.0' };

async function project(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe("init with a newer kit and the config's $schema", () => {
  it('moves the line and no other byte, so update --check has nothing to change', async () => {
    const dir = await project();
    edit(dir, CONFIG, (text) =>
      text.replace('"preset"', '"team": { "id": 1E+400,   "x": 1.10 },\n  "preset"'),
    );
    const before = read(dir, CONFIG);
    expect(before).toContain('@1.0.0/schema/');
    expect((await runInit(dir, ['--yes'], NEWER)).code).toBe(0);
    expect(read(dir, CONFIG)).toBe(before.replace('@1.0.0/schema/', '@1.1.0/schema/'));
    expect((await runUpdate(dir, ['--check'], NEWER)).code).toBe(0);
  });

  it.each([
    ["a value of the user's own", '"$schema": "./my.schema.json",'],
    ['no such line', ''],
  ])('leaves %s as it is', async (_name, line) => {
    const dir = await project();
    edit(dir, CONFIG, (text) => text.replace(/"\$schema": "[^"]*",/u, line));
    const before = read(dir, CONFIG);
    expect((await runInit(dir, ['--yes'], NEWER)).code).toBe(0);
    expect(read(dir, CONFIG)).toBe(before);
  });

  it.each([
    ['init', runInit],
    ['update', runUpdate],
  ] as const)('%s moves the last of two such lines, the one readers use', async (_name, run) => {
    const dir = await project();
    edit(dir, CONFIG, (text) => text.replace(/"\$schema": "[^"]*",/u, '$&\n  $&'));
    const before = read(dir, CONFIG);
    expect(before.split('@1.0.0/schema/')).toHaveLength(3);
    expect((await run(dir, ['--yes'], NEWER)).code).toBe(0);
    const last = before.lastIndexOf('@1.0.0/schema/');
    expect(read(dir, CONFIG)).toBe(
      before.slice(0, last) + before.slice(last).replace('@1.0.0/schema/', '@1.1.0/schema/'),
    );
    expect((await runUpdate(dir, ['--check'], NEWER)).code).toBe(0);
  });

  it.each([[[]], [['--guided']]])(
    'refuses a line of a newer kit before the first question, with %j',
    async (args) => {
      const dir = await project();
      edit(dir, CONFIG, (text) => text.replace('@1.0.0/schema/', '@2.0.0/schema/'));
      const { code, asked, stderr } = await runInit(dir, args, { ...NEWER, interactive: true });
      expect([code, asked]).toEqual([1, []]);
      expect(stderr).toContain('as its $schema says, newer than this one (1.1.0)');
    },
  );

  it('refuses a line of a newer kit, as update does, also without a lock, and writes nothing', async () => {
    const dir = await project();
    edit(dir, CONFIG, (text) => text.replace('@1.0.0/schema/', '@2.0.0/schema/'));
    unlinkSync(path.join(dir, LOCK));
    const before = projectText(dir);
    const { code, stderr } = await runInit(dir, ['--yes'], NEWER);
    expect(code).toBe(1);
    expect(stderr).toContain('as its $schema says, newer than this one (1.1.0)');
    expect(projectText(dir)).toBe(before);
  });
});
