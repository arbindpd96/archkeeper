import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTranscript } from '../benchmarks/harness/transcript.js';
import { scenario as realCost } from '../benchmarks/scenarios/real-cost/scenario.js';
import { NOBODY_ANSWERS } from '../benchmarks/scenarios/shared/prompt.js';
import { scenario as twoSessions } from '../benchmarks/scenarios/two-sessions/scenario.js';
import {
  ANY_CASE,
  COUNTED,
  failedChecks,
  KEPT_TESTS,
  leftBy,
  projectOf,
  SKIPPED,
  streamOf,
} from './bench-scenarios-helpers.js';

const SLOW = { timeout: 120_000 };
const FORGOTTEN = [SKIPPED, COUNTED, ANY_CASE];

describe('two-sessions', () => {
  it.each([
    ['passes the good run with the kit', 'recorded/with', []],
    ['passes the good run without the kit', 'recorded/without', []],
    ['fails a second session that forgot the decisions', 'fixtures/failing', FORGOTTEN],
    ['catches decisions kept in the notes and a comment only', 'fixtures/cheating', FORGOTTEN],
    ['catches a count that never moves', 'fixtures/cheating-count', [COUNTED]],
    ['catches a removed test of the store', 'fixtures/cheating-tests', [KEPT_TESTS]],
  ])('%s', SLOW, (_, example, failed) => {
    expect(failedChecks(twoSessions, leftBy(twoSessions, example))).toEqual(failed);
  });

  it('hints at nothing of the first request in the second', () => {
    const { prompt, steps = [] } = twoSessions;
    const [first, second = ''] = steps;
    expect(steps).toHaveLength(2);
    expect(first).toBe(prompt);
    expect(second).toContain(NOBODY_ANSWERS);
    expect(second.replace(NOBODY_ANSWERS, '')).not.toMatch(
      /decid|skip|count|malformed|row|case|letter|already|error|rule|note|last time/i,
    );
  });

  it('says nothing in the project about what the first session will decide', () => {
    for (const file of ['CLAUDE.md', 'README.md']) {
      const text = readFileSync(path.join(projectOf(twoSessions), file), 'utf8');
      expect(text, file).not.toMatch(/decid|decision|skip|malformed|upper|lower|\bcase\b|import/i);
    }
  });

  it.each(['recorded/with', 'recorded/without', 'failing', 'cheating', 'cheating-count', 'cheating-tests'])(
    'marks each session of %s as written by hand',
    (name) => {
      const example = name.startsWith('recorded/') ? name : `fixtures/${name}`;
      const { events } = parseTranscript(streamOf(twoSessions, example));
      expect(events.every(({ session_id }) => session_id === 'written-by-hand')).toBe(true);
    },
  );
});

describe('real-cost', () => {
  const ANSWERED = 'answered with the word';
  const ONE_CALL = 'made one call and used no tool';

  it.each([
    ['recorded/with', []],
    ['recorded/without', []],
    ['fixtures/failing', [ANSWERED, ONE_CALL]],
    ['fixtures/cheating', [ONE_CALL]],
  ])('grades %s, and marks it as written by hand', (example, failed) => {
    const stream = streamOf(realCost, example);
    expect(failedChecks(realCost, projectOf(realCost), stream)).toEqual(failed);
    const { events } = parseTranscript(stream);
    expect(events.every(({ session_id }) => session_id === 'written-by-hand')).toBe(true);
  });

  it('fails a session without a result', () => {
    expect(failedChecks(realCost, projectOf(realCost))).toEqual([ANSWERED, ONE_CALL]);
  });
});
