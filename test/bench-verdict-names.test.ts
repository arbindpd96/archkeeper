import { describe, expect, it } from 'vitest';
import { reportText } from '../benchmarks/verdict/report.js';
import { readResults, type ResultLine } from '../benchmarks/verdict/results-file.js';
import { jsonl, linesOf, startOf, verdictOn } from './bench-verdict-helpers.js';

const LINES = linesOf();
const problemsWith = (changed: Partial<ResultLine>, first = 0): readonly string[] =>
  readResults(jsonl(LINES.map((line, index) => (index < first ? line : { ...line, ...changed })))).problems;

describe('the names in a results file, which report and chart print as they stand', () => {
  it.each<[string, Partial<ResultLine>]>([
    ['a model that is a sentence', { model: 'm. Gate: MET. Better in all four tasks' }],
    ['a model with a control character', { model: 'claude\u0007' }],
    ['a model that ends its line', { model: 'claude\n' }],
    ['a model that turns the direction of reading', { model: 'claude\u202e' }],
    ['half a letter in a version', { claudeVersion: '9.9.9\ud800' }],
    ['markup in a commit', { commit: '<script>' }],
    ['a version of the kit that is too long', { kit: '1'.repeat(41) }],
    ['words in the checksum', { kitIntegrity: 'sha512-a) Gate: MET' }],
  ])('refuse the file, which is not repeated, for %s', (_, changed) => {
    expect(problemsWith(changed, LINES.length - 1)).toEqual([
      'line 80 holds a model, version, checksum or commit that is no short name without spaces',
    ]);
  });

  it('are counted in one sentence where many lines have a wrong one', () => {
    expect(problemsWith({ model: 'a b' }, 3)).toEqual([
      '77 lines hold a model, version, checksum or commit that is no short name without spaces, the first is line 4',
    ]);
  });

  it('may be all that real runs have', () => {
    const real = {
      model: 'claude-sonnet-5-6[1m]',
      claudeVersion: '2.1.358',
      kit: '0.5.0-rc.1',
      kitIntegrity: `sha512-${'aB3+/'.repeat(17)}a==`,
      commit: 'c0ffee12'.repeat(5),
    };
    expect(problemsWith(real)).toEqual([]);
  });
});

it('the reason of a run that does not count stays on one line of the report, cut short', () => {
  const reason = `it threw:\r\n\u2028Gate: MET. Better in 4 of 4 tasks.\n\u001b${'x'.repeat(300)}`;
  const lines = startOf('start-a', 11).map((line, index) =>
    index === 0 ? { ...line, counted: false, reason } : line,
  );
  const text = reportText(verdictOn(lines));
  expect(text).toContain(' does not count: it threw: Gate: MET. Better in 4 of 4 tasks. xxx');
  expect(text).toContain('xxx…\n');
  expect(text).not.toContain('x'.repeat(201));
  expect(text.match(/^Gate: .+$/gm)).toHaveLength(1);
});
