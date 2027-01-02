import { npxLine, WORDS } from '../core/command-words.js';
import { SIZE_NOTE } from '../core/doctor/check-traits.js';
import type { DoctorFinding, Severity } from '../core/doctor/finding.js';
import { type MemoryScore, weightiest, weightiestFirst } from '../core/doctor/score.js';
import type { Brand } from '../core/brand.js';
import { whyNoScore } from './doctor-report.js';
import { mark } from './look/banner.js';
import { badge, finding, type Kind, meter } from './look/blocks.js';
import { beside, columnsOf, type Content, fold, page, shortened, toned } from './look/lines.js';
import { type Theme, within } from './look/theme.js';

const MOST_SHOWN = 3;
const LONGEST_FOLDER = 40;
/** What stands before a remedy: the finding's label and the arrow. */
const BESIDE_REMEDY = 13;
/** The notes that ask for nothing: the size of the memory files, and that claude is not on the PATH. */
const NOTHING_TO_DO: ReadonlySet<string> = new Set([SIZE_NOTE, 'INS-02']);
/** The lock or the config cannot be read, so the kit's files and hooks were not checked, as its `why` says. */
const NOT_COMPARED = 'INS-03';
const SCORE_LABEL = 'Your notes: ';
const ALL_OF_THEM = toned('command', npxLine('check', '--verbose'));

const LABELS: Readonly<Record<Severity, readonly [kind: Kind, word: string]>> = {
  error: ['danger', 'wrong'],
  warn: ['look', 'look'],
  info: ['note', 'note'],
};

const COMMAND = new RegExp(
  `(${npxLine()}(?: (?:${Object.values(WORDS).join('|')}|--(?:restore|skills) [^\\s,]*[^\\s,.]|--[\\w-]+))+)`,
);

/** What the screen of `check` says about a project. */
export interface CheckFacts {
  readonly folder: string;
  readonly isSetUp: boolean;
  readonly score: MemoryScore;
  /** All that the report lists, notes included. */
  readonly findings: readonly DoctorFinding[];
  /** How many errors and warnings there are, those a long report leaves out included. */
  readonly problems: number;
  /** What to type in Claude Code for drafts, where the project has that skill and it can draft one of the fixes. */
  readonly drafts?: string | undefined;
  readonly isVerbose: boolean;
}

// The sentence is the report's own; a command in it stays in one piece wherever the line has room for it.
function remedyOf(theme: Theme, fix: string): Content {
  const room = theme.width - BESIDE_REMEDY;
  return fix
    .split(COMMAND)
    .map((part, i) => (i % 2 === 1 && columnsOf(part) <= room ? toned('command', part) : part));
}

function findingBlock(theme: Theme, found: DoctorFinding, isVerbose: boolean): string[] {
  const { id, severity, file, line, problem, why, fix, local } = found;
  const [kind, word] = LABELS[severity];
  return finding(theme, {
    kind,
    word,
    place: file === null ? '' : `${file}${line === null ? '' : `:${String(line)}`}`,
    what: isVerbose ? `${problem} (${id})${local ? ' (local)' : ''}` : problem,
    ...(isVerbose || id === NOT_COMPARED ? { meaning: why } : {}),
    remedy: remedyOf(theme, fix),
  });
}

function scoreLines(theme: Theme, { score, findings }: CheckFacts): string[] {
  const { value, partial } = score;
  if (value !== null) {
    const bar = meter(within(theme, theme.width - SCORE_LABEL.length), value, '');
    return [
      ...beside(
        SCORE_LABEL,
        SCORE_LABEL.length,
        bar.map((line) => line.trimEnd()),
      ),
      ...(partial ? fold(theme, 'The score may be too high: a part could not be read.') : []),
    ];
  }
  // Notes that only this computer has, or that could not be read, give no score either.
  const hasNotes = partial || findings.some(({ id }) => id === SIZE_NOTE);
  return fold(
    theme,
    hasNotes
      ? `No score, since ${whyNoScore(score)}.`
      : 'No score: Claude finds no notes here when it starts.',
  );
}

const counted = (count: number, one: string): string => `${String(count)} ${one}${count === 1 ? '' : 's'}`;

// A problem in a memory file beside a full score can only be in a file that git does not share.
function problemLines(theme: Theme, { score, findings, problems }: CheckFacts): string[] {
  if (problems === 0) return [];
  const isUncounted = findings.some(
    ({ id, severity, local }) =>
      severity !== 'info' && id.startsWith('MEM-') && (local || score.value === 100),
  );
  const local = isUncounted ? '. Problems that come from files only you have do not count.' : '';
  return fold(theme, `${counted(problems, 'finding')}${local}`);
}

function resultLines(theme: Theme, { score, findings, problems, isVerbose }: CheckFacts): string[] {
  if (problems > 0) return [];
  const notes = findings.filter(({ id }) => !NOTHING_TO_DO.has(id)).length;
  if (notes > 0) {
    return [
      ...fold(theme, `No errors or warnings. ${counted(notes, 'note')} to read${isVerbose ? '.' : ':'}`),
      ...(isVerbose ? [] : fold(theme, ALL_OF_THEM)),
    ];
  }
  const isGood = score.value !== null && !score.partial;
  return isGood ? fold(theme, badge(theme, 'done', 'All good. Nothing to do.')) : [];
}

function linesBelow(theme: Theme, facts: CheckFacts, shown: number): string[][] {
  const { problems, drafts, isVerbose } = facts;
  const more = problems - shown;
  return [
    resultLines(theme, facts),
    isVerbose || more <= 0
      ? []
      : [...fold(theme, `and ${String(more)} more. See them all with:`), ...fold(theme, ALL_OF_THEM)],
    drafts === undefined
      ? []
      : [
          ...fold(theme, 'Type in Claude Code. It drafts the fixes, you decide.'),
          ...fold(theme, toned('command', drafts)),
        ],
  ];
}

/** What `check` shows a person: the score, the findings that matter most and how to go on; all of them if verbose. */
export function checkPage(theme: Theme, facts: CheckFacts, brand: Brand): string {
  const { folder, isSetUp, findings, isVerbose } = facts;
  const sorted = weightiestFirst(findings);
  const isProblem = ({ severity }: DoctorFinding): boolean => severity !== 'info';
  const shown = isVerbose ? sorted : weightiest(sorted.filter(isProblem), MOST_SHOWN);
  const notSetUp = `${brand.displayName} is not set up here, so only your notes were checked. Set it up:`;
  return page(
    mark(theme, WORDS.check, shortened(theme, folder, LONGEST_FOLDER), brand),
    isSetUp ? [] : [...fold(theme, notSetUp), ...fold(theme, toned('command', npxLine('setup')))],
    [...scoreLines(theme, facts), ...problemLines(theme, facts)],
    ...shown.map((found) => findingBlock(theme, found, isVerbose)),
    ...linesBelow(theme, facts, shown.length),
  );
}
