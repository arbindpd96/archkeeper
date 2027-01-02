import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { installRows, onlyFinding } from './doctor-install-helpers.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';

const LOCAL = `${BRAND.stateDir}/local`;
const STATE = `${LOCAL}/compaction.json`;

async function projectWith(counts: string): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes', '--preset', 'small'], { brand: BRAND })).code).toBe(0);
  writeFiles(dir, { [`${LOCAL}/.gitignore`]: '*\n', [STATE]: counts });
  return dir;
}

describe('MEM-41: a next step that a compaction lost', () => {
  it('is a local note with both counts', async () => {
    const found = onlyFinding(await projectWith('{"kept":7,"lost":2}'), 'MEM-41');
    expect(found).toMatchObject({ severity: 'info', file: STATE, line: null, local: true });
    expect(found.problem).toBe('the next step was lost in 2 of 9 compactions on this computer.');
  });

  it('says that nothing is broken and what helps', async () => {
    const found = onlyFinding(await projectWith('{"kept":7,"lost":2}'), 'MEM-41');
    expect(found).toMatchObject({
      why: 'after a compaction Claude works from the summary. The start hook gives it the saved step again, so nothing is broken.',
      fix: 'nothing is required. If the saved step was out of date, save the progress more often.',
    });
  });

  it('says compaction for a single one', async () => {
    const found = onlyFinding(await projectWith('{"kept":0,"lost":1}'), 'MEM-41');
    expect(found.problem).toBe('the next step was lost in 1 of 1 compaction on this computer.');
  });

  it.each(['{"kept":9,"lost":0}', '{'])('is silent for the counts %s', async (counts) => {
    expect(installRows(await projectWith(counts))).toEqual([]);
  });
});
