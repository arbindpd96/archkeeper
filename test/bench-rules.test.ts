import { describe, expect, it } from 'vitest';
import { createBudget } from '../benchmarks/harness/budget.js';
import { gradeRun } from '../benchmarks/harness/grading.js';
import { invalidReason } from '../benchmarks/harness/hook-log.js';
import { leakIn, publishProblems } from '../benchmarks/harness/leaks.js';
import { parseTranscript } from '../benchmarks/harness/transcript.js';
import type { Check, Transcript } from '../benchmarks/harness/types.js';
import { BRAND } from '../src/core/brand.js';
import { SECRET_SAMPLES } from './secret-samples.js';

type Event = Record<string, unknown>;

const INIT: Event = { type: 'system', subtype: 'init', claude_code_version: '1.2.3', model: 'm' };
const RESULT: Event = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.5 };
const kitHook = (changes: Event = {}, context = `${BRAND.displayName} feature memory: none.`): Event => ({
  type: 'system',
  subtype: 'hook_response',
  hook_event: 'SessionStart',
  hook_name: 'SessionStart:startup',
  outcome: 'success',
  exit_code: 0,
  stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: context } }),
  ...changes,
});
const transcript = (...events: Event[]): Transcript =>
  parseTranscript(events.map((event) => JSON.stringify(event)).join('\n'));

describe('the budget cap', () => {
  it('starts a run only while twice its own limit still fits', () => {
    const budget = createBudget({ capUsd: 5, perRunUsd: 1 });
    budget.charge(1, false);
    expect(budget.canStart(2)).toBe(true);
    budget.charge(0.01, false);
    expect(budget.canStart(2)).toBe(false);
    expect(budget.canStart(1)).toBe(true);
    expect(budget.spentUsd()).toBeCloseTo(1.01);
  });

  it.each([undefined, Number.NaN, -1])('starts nothing after a run that cost %s', (cost) => {
    const budget = createBudget({ capUsd: 50, perRunUsd: 1 });
    expect(budget.charge(cost, false)).toBe(2);
    expect(budget.canStart(1)).toBe(false);
    expect(budget.isKnown()).toBe(false);
  });

  it.each([
    [undefined, 2],
    [0.03, 2],
    [2.5, 2.5],
  ])('charges a failed session that named a cost of %s the most a run may take, %s', (cost, charged) => {
    const budget = createBudget({ capUsd: 50, perRunUsd: 1 });
    expect(budget.charge(cost, true)).toBe(charged);
    expect(budget.spentUsd()).toBe(charged);
    expect(budget.canStart(1)).toBe(true);
  });

  it.each([
    [0, 1],
    [5, 0],
    [Number.POSITIVE_INFINITY, 1],
    [3.9, 1],
  ])('refuses a cap of %s with %s per run', (capUsd, perRunUsd) => {
    expect(() => createBudget({ capUsd, perRunUsd })).toThrow(RangeError);
  });

  it('accepts no cap above the maximum, whatever is typed', () => {
    expect(() => createBudget({ capUsd: 50, perRunUsd: 1 })).not.toThrow();
    expect(() => createBudget({ capUsd: 50.01, perRunUsd: 1 })).toThrow('at most US$50');
  });
});

describe('the hook-log rule', () => {
  it('counts a run with the kit whose hook log shows the kit’s session-start', () => {
    expect(invalidReason('with', transcript(kitHook(), INIT, RESULT))).toBeUndefined();
  });

  it.each([
    ['no hook at all', undefined],
    ['a hook that failed', kitHook({ outcome: 'error', exit_code: 1 })],
    ['a hook that was cancelled', kitHook({ outcome: 'cancelled' })],
    ['a hook with no exit code', kitHook({ exit_code: undefined })],
    ['another event', kitHook({ hook_event: 'Stop' })],
    ['another tool’s session-start', kitHook({}, 'Welcome back.')],
    ['a hook that printed no JSON', kitHook({ stdout: 'feature memory:' })],
  ])('does not count a run with the kit that logs %s', (_, hook) => {
    const events = hook === undefined ? [INIT, RESULT] : [hook, INIT, RESULT];
    expect(invalidReason('with', transcript(...events))).toContain('does not prove');
  });

  it.each([
    ['failed', { outcome: 'error', exit_code: 1 }],
    ['was cancelled, as after a timeout', { outcome: 'cancelled', exit_code: undefined }],
  ])('does not count a run with the kit in which a guard %s', (_, changes) => {
    const guard = kitHook({ hook_event: 'PreToolUse', hook_name: 'PreToolUse:Bash', ...changes });
    expect(invalidReason('with', transcript(kitHook(), INIT, guard, RESULT))).toContain('PreToolUse:Bash');
  });

  it('asks for the guards in the log only when Claude used a tool they watch', () => {
    const using = (name: string): Event => ({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name, input: {} }] },
    });
    const guard = kitHook({ hook_event: 'PreToolUse', stdout: '' });
    const reason = (...events: Event[]) =>
      invalidReason('with', transcript(kitHook(), INIT, ...events, RESULT));
    expect(reason(using('Bash'))).toContain('guards');
    expect(reason(using('Bash'), guard)).toBeUndefined();
    expect(reason(using('Read'))).toBeUndefined();
  });

  it('counts a run without the kit only when the kit’s hook is not in the log', () => {
    expect(invalidReason('without', transcript(INIT, RESULT))).toBeUndefined();
    expect(invalidReason('without', transcript(kitHook(), INIT, RESULT))).toContain('without it');
  });

  it.each(['error_max_turns', 'error_max_budget_usd'])(
    'counts a run that ended at its limit, %s',
    (subtype) => {
      const ended = { ...RESULT, subtype, is_error: true };
      expect(invalidReason('without', transcript(INIT, ended))).toBeUndefined();
    },
  );

  it.each([
    ['never started', [RESULT]],
    ['has no result', [INIT]],
    ['ended in an API error', [INIT, { ...RESULT, is_error: true }]],
    ['broke while running', [INIT, { ...RESULT, subtype: 'error_during_execution' }]],
  ])('does not count a run that %s', (_, events) => {
    expect(invalidReason('without', transcript(...events))).toBeDefined();
  });

  it('does not count a run whose stream has a broken line', () => {
    const stream = `${JSON.stringify(INIT)}\n{"type":\n${JSON.stringify(RESULT)}`;
    expect(invalidReason('without', parseTranscript(stream))).toContain('not JSON');
  });
});

describe('a transcript', () => {
  it('leaves the cost undefined when the result names none', () => {
    expect(transcript(INIT, { ...RESULT, total_cost_usd: undefined }).result?.costUsd).toBeUndefined();
  });

  it('adds up the tokens of every model and takes the last result', () => {
    const modelUsage = {
      a: { inputTokens: 1, outputTokens: 2 },
      b: { inputTokens: 10, cacheReadInputTokens: 5 },
    };
    const read = transcript(INIT, RESULT, { ...RESULT, modelUsage, total_cost_usd: 2 });
    expect(read.result?.costUsd).toBe(2);
    expect(read.result?.tokens).toEqual({ input: 11, output: 2, cacheRead: 5, cacheCreation: 0 });
  });

  it('lists the tool calls in order', () => {
    const content = [
      { type: 'text', text: 'Reading.' },
      { type: 'tool_use', name: 'Read', input: { file_path: 'a' } },
    ];
    expect(transcript({ type: 'assistant', message: { content } }).toolUses).toEqual([
      { name: 'Read', input: { file_path: 'a' } },
    ]);
  });
});

describe('the secret scan', () => {
  it.each(SECRET_SAMPLES)('refuses to publish a line with a %s, and does not repeat it', (_, secret) => {
    const problems = publishProblems(`{"ok":true}\n${JSON.stringify({ note: secret })}\n`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('line 2 holds a likely secret');
    expect(problems[0]).not.toContain(secret);
  });

  it('finds a secret in a property name and in a nested list', () => {
    const secret = `ghp_${'a'.repeat(36)}`;
    expect(leakIn(JSON.stringify({ [secret]: 1 }))).toBeDefined();
    expect(leakIn(JSON.stringify({ list: [{ deep: secret }] }))).toBeDefined();
  });

  it('finds the key in use even when it looks like no known key, also when JSON escapes it', () => {
    const key = 'plain"key';
    expect(leakIn(JSON.stringify({ note: `x ${key} y` }), key)).toBe('the API key in use');
    expect(leakIn(JSON.stringify({ note: 'nothing' }), key)).toBeUndefined();
  });

  it('refuses a file with a line that is not JSON, or with no lines, and passes a clean one', () => {
    expect(publishProblems('{"a":1}\nnope\n')).toEqual(['line 2 is not JSON']);
    expect(publishProblems('\n')).toEqual(['the file holds no results']);
    expect(publishProblems('{"a":1}\n')).toEqual([]);
  });
});

describe('the graders’ interface', () => {
  const input = { projectDir: '.', transcript: transcript(INIT, RESULT) };

  it('keeps only each check’s name and answer', () => {
    const check = { name: 'a', pass: true, secret: 'dropped' };
    expect(gradeRun(() => [check], input)).toEqual([{ name: 'a', pass: true }]);
  });

  it.each([
    ['no checks', []],
    ['a check without a name', [{ name: '', pass: true }]],
    [
      'two checks with one name',
      [
        { name: 'a', pass: true },
        { name: 'a', pass: false },
      ],
    ],
    ['an answer that is not yes or no', [{ name: 'a', pass: 1 }]],
  ])('refuses %s', (_, checks) => {
    expect(() => gradeRun(() => checks as Check[], input)).toThrow();
  });

  it('refuses a grader that answers differently the second time', () => {
    let calls = 0;
    const fickle = (): Check[] => [{ name: 'a', pass: (calls += 1) === 1 }];
    expect(() => gradeRun(fickle, input)).toThrow('two different answers');
  });
});
