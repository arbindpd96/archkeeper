import { existsSync, unlinkSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixtureCopy, writeFiles } from './helpers.js';
import { existingClaudeSetup, type InitRan, type InitSetup, runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { edit, LOCK, NEXT, read } from './update-helpers.js';

const SUFFIX = TEST_BRAND.sidecarSuffix;
const WHY = '.claude/skills/why/SKILL.md';
const ADVICE = new RegExp(
  `\\n((?: {2}\\S+\\n)+) {2}Take what you want from each into its file, delete the sidecar, ` +
    `then run npx ${TEST_BRAND.npmName} (\\S+)\\n {2}and commit the change together with ${LOCK}\\.\\n`,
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
    const ran = await runUpdate(dir, ['--yes'], NEXT);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain(`  AGENTS.md${SUFFIX}\n`);
    await follow(dir, ran, resolve, NEXT);
    expect((await runUpdate(dir, ['--check'], NEXT)).code).toBe(0);
  });

  it('is the same on a second init and in update --check while a sidecar waits', async () => {
    const dir = existingClaudeSetup();
    await runInit(dir, ['--yes']);
    expect((await runInit(dir, ['--yes'])).stdout).toMatch(ADVICE);
    expect((await runUpdate(dir, ['--check'])).stdout).toMatch(ADVICE);
  });
});
