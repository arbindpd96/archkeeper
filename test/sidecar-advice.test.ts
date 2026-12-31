import { existsSync, mkdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sidecarLines } from '../src/cli/init-report.js';
import { canSymlink, fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { existingClaudeSetup, type InitRan, type InitSetup, runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { dropBases, edit, LOCK, NEXT, read, SETTINGS } from './update-helpers.js';

const SUFFIX = TEST_BRAND.sidecarSuffix;
const WHY = '.claude/skills/why/SKILL.md';
const ADVICE = new RegExp(
  `\\n((?: {2}\\S+\\n)+) {2}Take what you want from each into its file, delete the sidecar, ` +
    `then run npx ${TEST_BRAND.npmName} (\\S+)\\n {2}and commit the change together with ${LOCK}\\.\\n`,
  'u',
);
const JSON_ADVICE = new RegExp(
  `\\n {2}(?:${SETTINGS}|\\.mcp\\.json)${SUFFIX}\\n {2}The kit adds JSON entries only to a regular UTF-8 text file, ` +
    `never to a symlink or a folder\\.\\n {2}Replace yours with such a file, delete the sidecar, ` +
    `then run npx ${TEST_BRAND.npmName} update and commit\\n {2}the change together with ${LOCK}; ` +
    `or keep the sidecar and commit it as it is\\.\\n`,
  'u',
);

type Resolve = (dir: string, file: string, sidecar: string) => void;

const takeKitVersion: Resolve = (dir, file, sidecar) => {
  writeFiles(dir, { [file]: read(dir, sidecar) });
};
const takeSome: Resolve = (dir, file) => {
  edit(dir, file, (text) => `${text}\nOne line taken from the kit.\n`);
};
const keepMine: Resolve = () => undefined;

const CHOICES: readonly (readonly [string, Resolve])[] = [
  ['takes the kit version', takeKitVersion],
  ['takes a part of it', takeSome],
  ['keeps their own', keepMine],
];

// Does what the printed advice says, in its order: each sidecar it lists resolved and deleted, then its command.
async function follow(dir: string, ran: InitRan, resolve: Resolve, setup: InitSetup): Promise<void> {
  const [, listed = '', command] = ADVICE.exec(ran.stdout) ?? [];
  const sidecars = listed.trim().split(/\s+/u);
  expect(sidecars[0]).toContain(SUFFIX);
  for (const sidecar of sidecars) {
    resolve(dir, sidecar.slice(0, -SUFFIX.length), sidecar);
    unlinkSync(`${dir}/${sidecar}`);
  }
  expect(command).toBe('update');
  expect((await runUpdate(dir, ['--check'], setup)).code).toBe(1);
  expect((await runUpdate(dir, ['--yes'], setup)).code).toBe(0);
  expect(sidecars.filter((sidecar) => existsSync(`${dir}/${sidecar}`))).toEqual([]);
}

describe('the sidecar advice, followed to the letter, leaves update --check passing (#45, #46)', () => {
  it.each(CHOICES)('after init, when the user %s', async (_choice, resolve) => {
    const dir = existingClaudeSetup();
    const ran = await runInit(dir, ['--yes']);
    expect(ran.code).toBe(2);
    await follow(dir, ran, resolve, {});
    const check = await runUpdate(dir, ['--check']);
    expect(check.code).toBe(0);
    expect(check.stdout).toContain('Check: nothing to change.');
  });

  it.each(CHOICES)('after update, for a file and a block, when the user %s', async (_choice, resolve) => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes']);
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    dropBases(dir);
    const ran = await runUpdate(dir, ['--yes'], NEXT);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain(`  AGENTS.md${SUFFIX}\n`);
    await follow(dir, ran, resolve, NEXT);
    expect((await runUpdate(dir, ['--check'], NEXT)).code).toBe(0);
  });

  describe.runIf(canSymlink())(
    'beside a symlinked settings.json, which the lock holds no version for',
    () => {
      const SIDECAR = `${SETTINGS}${SUFFIX}`;
      const OWN = '{ "env": { "TEAM": "1" } }\n';

      async function linkedSetup(): Promise<{ dir: string; ran: InitRan }> {
        const { dir } = fixtureCopy('ts-app');
        const shared = `${tempDir()}/settings.json`;
        writeFiles(dir, { '.claude/notes.md': 'Notes.\n' });
        writeFileSync(shared, OWN);
        symlinkSync(shared, `${dir}/${SETTINGS}`);
        const ran = await runInit(dir, ['--yes']);
        expect(ran.code).toBe(2);
        return { dir, ran };
      }

      it('says to replace the link with a regular file, after which update adds the entries', async () => {
        const { dir, ran } = await linkedSetup();
        expect(ran.stdout).toMatch(JSON_ADVICE);
        expect(ran.stdout).not.toContain('Take what you want');
        unlinkSync(`${dir}/${SETTINGS}`);
        writeFiles(dir, { [SETTINGS]: OWN });
        unlinkSync(`${dir}/${SIDECAR}`);
        expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
        expect(read(dir, SETTINGS)).toContain('"TEAM": "1"');
        expect(read(dir, SETTINGS)).toContain('guard-bash.mjs');
        expect(existsSync(`${dir}/${SIDECAR}`)).toBe(false);
        expect((await runUpdate(dir, ['--check'])).code).toBe(0);
      });

      it('says the sidecar may stay, after which update and --check pass', async () => {
        const { dir } = await linkedSetup();
        expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
        expect((await runUpdate(dir, ['--check'])).code).toBe(0);
      });

      it('gives the advice again when update writes a deleted sidecar again', async () => {
        const { dir } = await linkedSetup();
        unlinkSync(`${dir}/${SIDECAR}`);
        const again = await runUpdate(dir, ['--yes']);
        expect(again.code).toBe(2);
        expect(again.stdout).toMatch(JSON_ADVICE);
      });
    },
  );

  it.each([
    ['a folder', (file: string) => mkdirSync(file, { recursive: true })],
    [
      'not UTF-8 text',
      (file: string) => {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, Buffer.from('{ "env": { "TEAM": "Zo\u00eb" } }\n', 'latin1'));
      },
    ],
  ])('holds beside a settings.json that is %s, whichever way the user takes', async (_name, make) => {
    const { dir } = fixtureCopy('ts-app');
    const settings = path.join(dir, SETTINGS);
    make(settings);
    const ran = await runInit(dir, ['--yes']);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toMatch(JSON_ADVICE);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    renameSync(settings, path.join(tempDir(), 'settings.json'));
    writeFiles(dir, { [SETTINGS]: '{ "env": { "TEAM": "Zo\u00eb" } }\n' });
    unlinkSync(`${settings}${SUFFIX}`);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, SETTINGS)).toContain('"TEAM": "Zo\u00eb"');
    expect(read(dir, SETTINGS)).toContain('guard-bash.mjs');
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it.each([SETTINGS, '.mcp.json'])(
    'gives the sidecar of %s advice of its own beside a file sidecar',
    (file) => {
      const text = sidecarLines([`${file}${SUFFIX}`, `AGENTS.md${SUFFIX}`], TEST_BRAND).join('\n');
      expect(`\n${text}\n`).toMatch(ADVICE);
      expect(`\n${text}\n`).toMatch(JSON_ADVICE);
      expect(Math.max(...text.split('\n').map((line) => line.length))).toBeLessThanOrEqual(100);
    },
  );

  it('is the same on a second init and in update --check while a sidecar waits', async () => {
    const dir = existingClaudeSetup();
    await runInit(dir, ['--yes']);
    expect((await runInit(dir, ['--yes'])).stdout).toMatch(ADVICE);
    expect((await runUpdate(dir, ['--check'])).stdout).toMatch(ADVICE);
  });
});
