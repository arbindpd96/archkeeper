import { npxLine, WORDS } from '../core/command-words.js';
import { SIZE_NOTE } from '../core/doctor/check-traits.js';
import type { DoctorFinding, Severity } from '../core/doctor/finding.js';
import { type MemoryScore, weightiestFirst } from '../core/doctor/score.js';
import type { Brand } from '../core/brand.js';
import { whyNoScore } from './doctor-report.js';
import { mark } from './look/banner.js';
import { badge, finding, type Kind, meter } from './look/blocks.js';
import { columnsOf, type Content, fold, page, shortened, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';

const MOST_SHOWN = 3;
const LONGEST_FOLDER = 40;
/** What stands before a remedy: the finding's label and the arrow. */
const BESIDE_REMEDY = 13;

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
  const { severity, file, line, problem, why, fix } = found;
  const [kind, word] = LABELS[severity];
  return finding(theme, {
    kind,
    word,
    place: file === null ? '' : `${file}${line === null ? '' : `:${String(line)}`}`,
    what: problem,
    ...(isVerbose ? { meaning: why } : {}),
    remedy: remedyOf(theme, fix),
  });
}

function scoreLines(theme: Theme, { score, findings, problems }: CheckFacts): string[] {
  const { value, partial } = score;
  if (value !== null) {
    return [
      ...meter(theme, value, `${String(problems)} ${problems === 1 ? 'finding' : 'findings'}`),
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

function linesBelow(theme: Theme, facts: CheckFacts, shown: number): string[][] {
  const { score, problems, drafts, isVerbose } = facts;
  const isGood = problems === 0 && score.value !== null && !score.partial;
  const more = problems - shown;
  return [
    isGood ? fold(theme, badge(theme, 'done', 'All good. Nothing to do.')) : [],
    isVerbose || more <= 0
      ? []
      : [
          ...fold(theme, `and ${String(more)} more. See them all with:`),
          ...fold(theme, toned('command', npxLine('check', '--verbose'))),
        ],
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
  const shown = isVerbose
    ? sorted
    : sorted.filter(({ severity }) => severity !== 'info').slice(0, MOST_SHOWN);
  return page(
    mark(theme, WORDS.check, shortened(theme, folder, LONGEST_FOLDER), brand),
    isSetUp ? [] : fold(theme, `${brand.displayName} is not set up here, so only your notes were checked.`),
    scoreLines(theme, facts),
    ...shown.map((found) => findingBlock(theme, found, isVerbose)),
    ...linesBelow(theme, facts, shown.length),
  );
}
