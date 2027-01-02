import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { blockReason } from './hook-helpers.js';
import { failed, project, ran, save, stop } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };
const failure = (check: string): string =>
  `${BRAND.displayName} proof: the last ${check} with a clear result failed, and no later run shows that it passes. Fix it if you caused it, else say plainly that it still fails. Do not call the task done.`;
const FAILED = failure('test run');

describe('the proof part of a stop after a check that failed', () => {
  it('says that a check failed when the message does not', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
    expect(stop(dir, 'Done.')).toEqual(SILENT);
  });

  it.each([
    ['npx tsc --noEmit', 'type check'],
    ['npm run lint', 'lint run'],
    ['npm run build', 'build'],
  ])('names the kind of check when %s failed', (command, check) => {
    const dir = project();
    ran(dir, 'npm test');
    failed(dir, command);
    expect(blockReason(stop(dir, 'Done.'))).toBe(failure(check));
  });

  it('takes a later run whose result a pipe hid for no pass of a failed check', () => {
    const dir = project();
    failed(dir, 'npm test');
    ran(dir, 'npm test | tail -5');
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
  });

  it('is silent when a later command of the line may be what failed', () => {
    const dir = project();
    failed(dir, 'npm test && git push', 'rejected');
    expect(stop(dir, 'Done.')).toEqual(SILENT);
  });

  it('is silent about a failure the message admits', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(stop(dir, 'One test still fails: the rounding is wrong.')).toEqual(SILENT);
  });

  it('keeps a failure open until a check of its kind passes', () => {
    const dir = project();
    failed(dir, 'npm test -- total');
    ran(dir, 'npm run lint');
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
    ran(dir, 'npm test');
    save(dir, 'src/new.ts', 'x\n');
    expect(stop(dir, 'Done.')).toEqual(SILENT);
  });
});
