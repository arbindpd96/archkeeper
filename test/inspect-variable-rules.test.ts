import { describe, expect, it } from 'vitest';
import { VARIABLE_RULES } from '../src/core/inspect/known-settings.js';
import { timesReference } from './time-limit.js';

const NAME_LENGTH = 100_000;
/** Far above the 1 that a rule takes, since the ratio differs between systems. */
const MOST_TIMES_REFERENCE = 20;

const filled = (start: string, word: string): string =>
  `${start}${word.repeat(Math.ceil(NAME_LENGTH / word.length))}\n`;

/** Long names made of each word of a rule, alone and after the word before it; the last character fits no rule. */
function longNames(rule: RegExp): string[] {
  const words = rule.source.replaceAll(/\\w|\(\?[:=!]|\(\?<!/g, ' ').match(/\w+/g) ?? [];
  return words.flatMap((word, index) => [
    filled('', word),
    filled('', `${word}_`),
    filled(`${words[index - 1] ?? ''}_`, word),
  ]);
}

const rules = Object.entries(VARIABLE_RULES).flatMap(([kind, list]) =>
  list.map((rule, index) => ({ kind, number: index + 1, rule })),
);

describe('the rules on the names of variables', () => {
  it.each(rules)('judge a name of any length in time: $kind, rule $number', ({ rule }) => {
    const names = longNames(rule);
    expect(names.length).toBeGreaterThan(30);
    const times = timesReference(() => {
      expect(names.filter((name) => rule.test(name))).toEqual([]);
    });
    expect(times, 'times the fixed work of test/time-limit.ts').toBeLessThan(MOST_TIMES_REFERENCE);
  });
});
