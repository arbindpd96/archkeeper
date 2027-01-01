import type { CheckContext, Draft } from '../check-context.js';
import { type MemoryText, memoryTexts } from './paragraphs.js';
import { withoutMarker } from './plain-lines.js';
import { ruleHeuristic } from './rule-heuristic.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// Not "expires" or "due": those are mostly about data, such as a test card or an invoice.
const TERM = String.raw`\b(?:until|till|deadline(?: is|:)?) (?:the )?(?:end of )?`;
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
const ISO_TERM = new RegExp(String.raw`${TERM}(\d{4})-(0[1-9]|1[0-2])(?:-(\d{2}))?(?![\w-])`, 'gi');
const WRITTEN_TERM = new RegExp(
  String.raw`${TERM}(?:${DAY} )?(${MONTHS.join('|')})[a-z]{0,6}\.?,? (?:${DAY},? )?(\d{4})\b`,
  'gi',
);
/** Words that make a date part of a story, or of what some data means, so that nothing is over. */
const STORY =
  /\b(?:was|were|had|did|used|ran|kept|(?:we|they|it|team) [a-z]{1,20}ed|rows?|records?|data|entries|seeds?|fixtures?|mocks?|samples?|trial|since|from)\b/i;
const TABLE_ROW = /^[\s>]*\||\s\|\s/;
const NEAR = 80;

const GOOD = '(?:clean|good|high[- ]quality|quality|readable|maintainable|elegant|robust|proper|meaningful)';
const PLATITUDE = new RegExp(
  `^(?:always |please |you (?:should|must) )?(?:${[
    `(?:write|keep|produce) (?:the )?${GOOD}(?:(?:,|,? and) ${GOOD}){0,3} (?:code|tests)`,
    '(?:keep|make) (?:the |your )?code (?:clean|readable|maintainable|tidy)',
    '(?:follow|use) (?:the )?(?:(?:best|good|industry|standard|coding) ){1,3}practices',
    'format (?:the |your )?code (?:nicely|properly|well|correctly)',
    '(?:be (?:careful|thorough|smart)|use common sense|think carefully)',
  ].join('|')})[.!]?$`,
  'i',
);
/** A heading or a list's introduction that says what is below it is an example, mostly of a bad line. */
const BAD = /\b(?:bad|vague|wrong|avoid|never|don['’]t|instead of|examples?)\b/i;

function isExample(text: string, intro: string): boolean {
  if (/:[*_`]*$/.test(intro.slice(-9))) return true;
  const isBelow = withoutMarker(text) !== text || intro.startsWith('#');
  return isBelow && BAD.test(intro.slice(0, 300));
}

interface Term {
  readonly date: string;
  readonly at: number;
  readonly lastDay: string;
  readonly near: string;
}

// A date without a day lasts to the end of its month, and as text `-31` is never before a day of it.
function datesIn(text: string): Term[] {
  const near = (index: number, length: number): string =>
    `${text.slice(Math.max(0, index - NEAR), index)} ${text.slice(index + length, index + length + NEAR)}`;
  const found = (match: RegExpExecArray, year = '', month = '', day?: string): Term => {
    const date = [year, month, day?.padStart(2, '0') ?? []].flat().join('-');
    return {
      date,
      at: match.index,
      lastDay: day === undefined ? `${date}-31` : date,
      near: near(match.index, match[0].length),
    };
  };
  return [
    ...[...text.matchAll(ISO_TERM)].map((match) => found(match, match[1], match[2], match[3])),
    ...[...text.matchAll(WRITTEN_TERM)].map((match) => {
      const month = String(MONTHS.indexOf((match[2] ?? '').toLowerCase()) + 1).padStart(2, '0');
      return found(match, match[4], month, match[1] ?? match[3]);
    }),
  ];
}

function pastDates({ file, paragraphs }: MemoryText, today: string): Draft[] {
  return paragraphs.flatMap(({ text, lineAt }): Draft[] => {
    const past = datesIn(text).find(({ lastDay, near }) => lastDay < today && !STORY.test(near));
    if (past === undefined || TABLE_ROW.test(text)) return [];
    return [
      {
        id: 'MEM-33',
        severity: 'info',
        file,
        line: lineAt(past.at),
        problem: `this line sets a term that ended (${past.date}).`,
        why: 'Claude may still follow it, or treat what it says as current.',
        fix: 'delete the line if it is over, or give it a new date.',
      },
    ];
  });
}

function platitudes({ file, paragraphs }: MemoryText): Draft[] {
  return paragraphs.flatMap(({ text, lineAt, intro, goesOn }): Draft[] => {
    const words = withoutMarker(text);
    if (goesOn || !PLATITUDE.test(words) || isExample(text, intro)) return [];
    return [
      {
        id: 'MEM-37',
        severity: 'info',
        file,
        line: lineAt(0),
        problem: 'this line asks for something good without saying what that is here.',
        why: 'Claude cannot check its work against it, and it costs context in every session.',
        fix: 'say what to do in a way one can verify, such as "Use 2-space indentation", or delete it.',
        group: { key: `MEM-37 ${file}`, others: 'lines in this file' },
      },
    ];
  });
}

/**
 * MEM-33, a term that has ended; MEM-36, a rule without exceptions that no setting enforces; and MEM-37, a line that
 * is only a platitude. `today` is a date such as `2026-12-29`.
 */
export function wordingHeuristics(context: CheckContext, today: string): Draft[] {
  const texts = memoryTexts(context);
  return [
    ...texts.flatMap((one) => [...pastDates(one, today), ...platitudes(one)]),
    ...ruleHeuristic(context, texts),
  ];
}
