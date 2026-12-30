import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { CONFIG, installAt, installRows, onlyFinding } from './doctor-install-helpers.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';
import { edit } from './update-helpers.js';

const FULL = ['--yes', '--preset', 'full'];

async function withStopCheck(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, [...FULL, '--stop-check'], { brand: BRAND })).code).toBe(0);
  return dir;
}

describe('INS-17: a stop check that nobody agreed to on this computer', () => {
  it('is a local note with the command, and gone once someone agrees', async () => {
    const dir = await withStopCheck();
    expect(installRows(dir)).toEqual([]);
    edit(dir, 'package.json', (text) => text.replace('"test": "vitest run"', '"test": "vitest run --bail"'));
    const found = onlyFinding(dir, 'INS-17');
    expect(found).toMatchObject({ severity: 'info', file: CONFIG, line: null, local: true });
    expect(found.problem).toContain('does not run "npm run test" here: nobody has agreed to it');
    expect(found.problem).toContain('as it stands now; a changed script needs a new yes.');
    expect(found.fix).toBe(`run npx ${BRAND.npmName} update in a terminal to agree.`);
    expect((await runInit(dir, [...FULL, '--stop-check'], { brand: BRAND })).code).toBe(0);
    expect(installRows(dir)).toEqual([]);
  });

  it('says what to fix first where the command cannot be read', async () => {
    const dir = await withStopCheck();
    writeFiles(dir, { 'package.json': '{' });
    const found = installAt(dir).findings.find(({ id }) => id === 'INS-17');
    expect(found?.problem).toContain('package.json or .npmrc cannot be read');
    expect(found?.fix).toMatch(/^fix that, then run /);
  });

  it('is silent while no stop check is on', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, FULL, { brand: BRAND })).code).toBe(0);
    expect(installRows(dir)).toEqual([]);
  });
});
