import { type CheckContext, type Draft, filesWithin, isMemoryFile } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';
import { type PlainLine, plainLines } from './plain-lines.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TERM = String.raw`\b(?:until|till|expires?(?: on| in)?|due(?: on| by)?|deadline(?: is|:)?) (?:the )?(?:end of )?`;
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
const ISO_TERM = new RegExp(String.raw`${TERM}(\d{4})-(0[1-9]|1[0-2])(?:-(\d{2}))?(?![\w-])`, 'gi');
const WRITTEN_TERM = new RegExp(
  String.raw`${TERM}(?:${DAY} )?(${MONTHS.join('|')})[a-z]{0,6}\.?,? (?:${DAY},? )?(\d{4})\b`,
  'gi',
);
/** Words that make a date part of a story, or of what some data means, so that nothing is over. */
const STORY = /\b(?:was|were|had|did|used|ran|kept|rows?|records?|data|entries|since|from)\b/i;
const NEAR = 80;

const FORBIDS = /\b(?:never|do not|don['’]t|must not|mustn['’]t)\b/i;
/** A rule with an exception is a matter of judgement, which no deny rule can take. */
const EXCEPTION = /\b(?:unless|without|except|until|before)\b/i;
const FORBIDDEN: readonly (readonly [name: string, pattern: RegExp])[] = [
  ['reading .env files', /\b(?:read|open|cat|print|show|access)\b.{0,60}\.env\b/i],
  ['a force push', /\bforce[- ]push|\bpush\b.{0,20} (?:--force|-f)\b/i],
  ['rm -rf', /\brm -(?:rf|fr)\b/],
  ['--no-verify', /--no-verify\b/],
];
const REACH = 160;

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

/** A file written for Claude, with its lines outside code. */
interface MemoryText {
  readonly file: string;
  readonly lines: readonly PlainLine[];
}

function memoryTexts(context: CheckContext): MemoryText[] {
  return filesWithin(context, MAX_HOPS)
    .filter(({ path }) => isMemoryFile(context, path))
    .map(({ path }) => ({ file: path, lines: plainLines(context, path) }));
}

// A date without a day lasts to the end of its month, and as text `-31` is never before a day of it.
function datesIn(text: string): { readonly date: string; readonly lastDay: string; readonly near: string }[] {
  const near = (index: number, length: number): string =>
    `${text.slice(Math.max(0, index - NEAR), index)} ${text.slice(index + length, index + length + NEAR)}`;
  const found = (match: RegExpExecArray, year = '', month = '', day?: string) => {
    const date = [year, month, day?.padStart(2, '0') ?? []].flat().join('-');
    return {
      date,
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

function pastDates({ file, lines }: MemoryText, today: string): Draft[] {
  return lines.flatMap(({ text, line }): Draft[] => {
    const past = datesIn(text).find(({ lastDay, near }) => lastDay < today && !STORY.test(near));
    if (past === undefined) return [];
    return [
      {
        id: 'MEM-33',
        severity: 'info',
        file,
        line,
        problem: `this line sets a term that ended (${past.date}).`,
        why: 'Claude may still follow it, or treat what it says as current.',
        fix: 'delete the line if it is over, or give it a new date.',
      },
    ];
  });
}

function platitudes({ file, lines }: MemoryText): Draft[] {
  return lines.flatMap(({ text, line, goesOn }): Draft[] => {
    const words = text.trim().replace(/^(?:[-*+]|\d{1,9}[.)])\s+/, '');
    if (goesOn || !PLATITUDE.test(words)) return [];
    return [
      {
        id: 'MEM-37',
        severity: 'info',
        file,
        line,
        problem: 'this line asks for something good without saying what that is here.',
        why: 'Claude cannot check its work against it, and it costs context in every session.',
        fix: 'say what to do in a way one can verify, such as "Use 2-space indentation", or delete it.',
      },
    ];
  });
}

function forbiddenIn(text: string): string[] {
  const start = FORBIDS.exec(text)?.index;
  if (start === undefined) return [];
  const [rule = ''] = text.slice(start, start + REACH).split(/[.!?;]\s/, 1);
  if (EXCEPTION.test(rule)) return [];
  return FORBIDDEN.filter(([, pattern]) => pattern.test(rule)).map(([name]) => name);
}

function unenforced({ graph }: CheckContext, texts: readonly MemoryText[]): Draft[] {
  const mayEnforce = graph.settings.some(
    ({ readable, lineOf }) =>
      !readable ||
      [['permissions', 'deny'], ['hooks', 'PreToolUse'], ['sandbox']].some(
        (key) => lineOf(...key) !== undefined,
      ),
  );
  if (mayEnforce) return [];
  const rules = texts.flatMap(({ file, lines }) =>
    lines.flatMap(({ text, line }) => forbiddenIn(text).map((name) => ({ file, line, name }))),
  );
  const [first] = rules;
  if (first === undefined) return [];
  const names = [...new Set(rules.map(({ name }) => name))];
  return [
    {
      id: 'MEM-36',
      severity: 'info',
      file: first.file,
      line: first.line,
      problem: `the memory files forbid ${names.join(', ')}, and nothing in this project's settings enforces it.`,
      why: 'Claude Code treats memory files as context, so Claude can still do it.',
      fix: 'if the rule has no exceptions, add a permissions.deny rule or a PreToolUse hook to .claude/settings.json.',
    },
  ];
}

/**
 * MEM-33, a term that has ended; MEM-36, a rule without exceptions that no setting enforces; and MEM-37, a line that
 * is only a platitude. `today` is a date such as `2026-12-29`.
 */
export function wordingHeuristics(context: CheckContext, today: string): Draft[] {
  const texts = memoryTexts(context);
  return [
    ...texts.flatMap((one) => [...pastDates(one, today), ...platitudes(one)]),
    ...unenforced(context, texts),
  ];
}
