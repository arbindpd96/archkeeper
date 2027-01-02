import { describe, expect, it } from 'vitest';
import { reportText } from '../benchmarks/verdict/report.js';
import { readResults, type ResultLine } from '../benchmarks/verdict/results-file.js';
import { jsonl, linesOf, verdictOn } from './bench-verdict-helpers.js';

const LINES = linesOf();
const problemsWith = (last: Partial<ResultLine>): readonly string[] =>
  readResults(jsonl(LINES.map((line, index) => (index === LINES.length - 1 ? { ...line, ...last } : line))))
    .problems;

describe('the commit of the harness', () => {
  it('has to be one, and the message says how to get there', () => {
    expect(problemsWith({ commit: 'beef' })).toEqual([
      'it mixes commits of the harness: c0ffee1234567890, beef. All starts need one commit: keep that of the first, press "Re-run all jobs" on that start on GitHub, which keeps its commit, and publish the other files too',
    ]);
  });
});

describe('the kit a verdict is about', () => {
  it('stands in the report with its version and its checksum', () => {
    expect(reportText(verdictOn(LINES))).toContain('\nThe kit under test: 1.2.3 (sha512-made-up).\n');
  });

  it.each([
    ['two versions', { kit: '1.2.4' }, '1.2.4 (sha512-made-up)'],
    ['two packages under one version', { kitIntegrity: 'sha512-other' }, '1.2.3 (sha512-other)'],
  ])('has to be one: %s get no verdict', (_, last, other) => {
    expect(problemsWith(last)).toEqual([`it mixes versions of the kit: 1.2.3 (sha512-made-up), ${other}`]);
  });

  it.each([
    ['the kit of the repository', { kit: null, kitIntegrity: null }],
    ['a version without its checksum', { kitIntegrity: null }],
    ['a line from before there were versions', { kit: undefined, kitIntegrity: undefined }],
  ])('has to be a published one, not %s', (_, last) => {
    expect(problemsWith(last)).toEqual([
      '1 live runs do not name the published version of the kit and its checksum',
    ]);
  });

  it('may be missing in made-up data, which is never a result', () => {
    const dry = LINES.map((line) => ({ ...line, mode: 'dry' as const, kit: null, kitIntegrity: null }));
    expect(readResults(jsonl(dry)).problems).toEqual([]);
    expect(reportText(verdictOn(dry))).toContain('\nThe kit under test: not published.\n');
  });
});
