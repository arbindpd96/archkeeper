import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { blockReason, messageOf } from './hook-helpers.js';
import { failed, project, ran, save, stop } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };
const failure = (check: string, hint = ''): string =>
  `${BRAND.displayName} proof: the last ${check} with a clear result failed, and no later run shows that it passes.${hint} Fix it if you caused it, else say plainly that it still fails. Do not call the task done.`;
const FAILED = failure('test run');
const FAILED_BEFORE_A_PIPE = failure(
  'test run',
  ' A pipe or a command behind it hides the result, so run it alone.',
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the proof part of a stop after a check that failed', () => {
  it('says that a check failed when the message does not', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
    expect(blockReason(stop(dir, 'Done.'))).toBeUndefined();
  });

  it('tells the person, once until the check passes, when the turn ends with the failure', () => {
    const dir = project();
    const line = `${BRAND.displayName}: the last test run failed, and none has passed since.`;
    failed(dir, 'npm test');
    expect(messageOf(stop(dir, 'Done.'))).toBeUndefined();
    expect(stop(dir, 'Done.')).toEqual({ kind: 'done', output: { systemMessage: line } });
    expect(stop(dir, 'Done.')).toEqual(SILENT);
    ran(dir, 'npm test');
    expect(stop(dir, 'Done.')).toEqual(SILENT);
    failed(dir, 'npm test');
    expect(messageOf(stop(dir, 'Done.'))).toBeUndefined();
    expect(messageOf(stop(dir, 'Done.'))).toBe(line);
  });

  it('asks as if nothing had run, and keeps a failure open, after a make that ran nothing', () => {
    const idle = { tool_response: { stdout: "make: 'test' is up to date.\n", stderr: '' } };
    const claim = 'All tests pass.';
    const [dir, untested, red] = [project(), project(), project()];
    ran(dir, 'make test', idle);
    expect(blockReason(stop(dir, claim))).toBe(blockReason(stop(untested, claim)) ?? 'a question');
    failed(red, 'make test');
    ran(red, 'make test', idle);
    expect(blockReason(stop(red, 'Done.'))).toBe(FAILED);
  });

  it('tells the person nothing that the message itself admits', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
    expect(stop(dir, 'One test still fails.', { stop_hook_active: true })).toEqual(SILENT);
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
    ran(dir, 'npm run lint | tail -5');
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
    ran(dir, 'npm test | tail -5');
    expect(blockReason(stop(dir, 'All tests pass.'))).toBe(FAILED_BEFORE_A_PIPE);
  });

  it('says it when only the output behind a pipe tells of the failure, whatever Claude wrote', () => {
    const dir = project();
    ran(dir, 'npm test 2>&1 | tail -5', { tool_response: { stdout: 'Tests:       1 failed, 1 total\n' } });
    expect(blockReason(stop(dir, 'All tests pass.'))).toBe(FAILED);
  });

  it('is silent when a later command of the line may be what failed', () => {
    const dir = project();
    failed(dir, 'npm test && git push', 'rejected');
    expect(stop(dir, 'Done.')).toEqual(SILENT);
  });

  it('tells Claude nothing about a failure the message admits', () => {
    const dir = project();
    failed(dir, 'npm test');
    expect(blockReason(stop(dir, 'One test still fails: the rounding is wrong.'))).toBeUndefined();
  });

  it('counts each target of one command', () => {
    const dir = project();
    failed(dir, 'make lint');
    ran(dir, 'make lint test');
    expect(stop(dir, 'All tests pass.')).toEqual(SILENT);
  });

  it('takes a failed command with several targets for a failed test, and counts it three times', () => {
    const dir = project();
    const answers = [1, 2, 3].map(() => failed(dir, 'make lint test', 'expected 3 to be 4'));
    expect(answers.map((answer) => JSON.stringify(answer).includes('three times'))).toEqual([
      false,
      false,
      true,
    ]);
    expect(blockReason(stop(dir, 'Done.'))).toBe(FAILED);
    ran(dir, 'npm test');
    expect(stop(dir, 'Done.')).toEqual(SILENT);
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
