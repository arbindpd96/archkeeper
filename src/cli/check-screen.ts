import { npxLine, WORDS } from '../core/command-words.js';
import { LIVE, SIZE_NOTE } from '../core/doctor/check-traits.js';
import type { DoctorFinding, Severity } from '../core/doctor/finding.js';
import { type MemoryScore, weightiest, weightiestFirst } from '../core/doctor/score.js';
import type { Brand } from '../core/brand.js';
import { counted, placeOf } from '../core/text.js';
import { NOT_COUNTED, whyNoScore } from './doctor-report.js';
import { mark } from './look/banner.js';
import { badge, finding, type Kind, meter, withCommand } from './look/blocks.js';
import { beside, fold, page, shortened } from './look/lines.js';
import { type Theme, within } from './look/theme.js';
import { wholeCommands } from './screen.js';

const MOST_SHOWN = 3;
const LONGEST_FOLDER = 40;
/** What stands before a remedy: the finding's label and the arrow. */
const BESIDE_REMEDY = 13;
/** The notes that ask for nothing: the size of the memory files, no claude on the PATH, and what `--live` saw. */
const NOTHING_TO_DO: ReadonlySet<string> = new Set([SIZE_NOTE, 'INS-02', LIVE]);
/** The lock or the config cannot be read, so the kit's files and hooks were not checked, as its `why` says. */
const NOT_COMPARED = 'INS-03';
const SCORE_LABEL = 'Your notes: ';
const ALL_OF_THEM = npxLine('check', '--verbose');

const LABELS: Readonly<Record<Severity, readonly [kind: Kind, word: string]>> = {
  error: ['danger', 'wrong'],
  warn: ['look', 'look'],
  info: ['note', 'note'],
};

/** What the screen of `check` says about a project. */
export interface CheckFacts {
  readonly folder: string;
  readonly isSetUp: boolean;
  readonly score: MemoryScore;
  /** All that the report lists, notes included. */
  readonly findings: readonly DoctorFinding[];
  /** How many errors and warnings there are, those a long report leaves out included. */
  readonly problems: number;
  /** Whether one of them is in a memory file that the score is not made of. */
  readonly hasUncounted: boolean;
  /** What to type in Claude Code for drafts, where the project has that skill and it can draft one of the fixes. */
  readonly drafts?: string | undefined;
  readonly isVerbose: boolean;
}

function findingBlock(theme: Theme, found: DoctorFinding, isVerbose: boolean): string[] {
  const { id, severity, problem, why, fix, local } = found;
  const [kind, word] = LABELS[severity];
  return finding(theme, {
    kind,
    word,
    place: placeOf(found),
    what: isVerbose ? `${problem} (${id})${local ? ' (local)' : ''}` : problem,
    ...(isVerbose || id === NOT_COMPARED ? { meaning: why } : {}),
    remedy: wholeCommands(fix, theme.width - BESIDE_REMEDY),
  });
}

function scoreLines(theme: Theme, { score, findings }: CheckFacts): string[] {
  const { value, partial } = score;
  if (value !== null) {
    const points = meter(within(theme, theme.width - SCORE_LABEL.length), value);
    return [
      ...beside(SCORE_LABEL, SCORE_LABEL.length, points),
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

function problemLines(theme: Theme, { problems, hasUncounted }: CheckFacts): string[] {
  if (problems === 0) return [];
  const local = hasUncounted ? `. ${NOT_COUNTED}` : '';
  return fold(theme, `${counted(problems, 'finding')}${local}`);
}

/** The notes that are worth a line where there is no problem. */
function notesToRead({ findings, problems }: CheckFacts): DoctorFinding[] {
  return problems > 0 ? [] : findings.filter(({ id }) => !NOTHING_TO_DO.has(id));
}

function resultLines(theme: Theme, facts: CheckFacts): string[] {
  const { score, problems, isVerbose } = facts;
  if (problems > 0) return [];
  const notes = notesToRead(facts).length;
  if (notes === 1 && !isVerbose) return fold(theme, 'No errors or warnings.');
  if (notes > 0) {
    const said = `No errors or warnings. ${counted(notes, 'note')} to read`;
    return isVerbose ? fold(theme, `${said}.`) : withCommand(theme, `${said}:`, ALL_OF_THEM);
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
      : withCommand(theme, `and ${String(more)} more. See them all with:`, ALL_OF_THEM),
    drafts === undefined
      ? []
      : withCommand(theme, 'Type in Claude Code. It drafts the fixes, you decide.', drafts),
  ];
}

// A single note stands there itself, since the command that shows it would take as many lines.
// What `--live` saw always does, since the person asked for it.
function shownOf(facts: CheckFacts): readonly DoctorFinding[] {
  const sorted = weightiestFirst(facts.findings);
  if (facts.isVerbose) return sorted;
  const notes = notesToRead(facts);
  const problems = sorted.filter(({ id, severity }) => severity !== 'info' && id !== LIVE);
  return [
    ...(notes.length === 1 ? notes : weightiest(problems, MOST_SHOWN)),
    ...sorted.filter(({ id }) => id === LIVE),
  ];
}

/** What `check` shows a person: the score, the findings that matter most and how to go on; all of them if verbose. */
export function checkPage(theme: Theme, facts: CheckFacts, brand: Brand): string {
  const { folder, isSetUp, isVerbose } = facts;
  const shown = shownOf(facts);
  const notSetUp = `${brand.displayName} is not set up here, so only your notes were checked. Set it up:`;
  return page(
    mark(theme, WORDS.check, shortened(theme, folder, LONGEST_FOLDER), brand),
    isSetUp ? [] : withCommand(theme, notSetUp, npxLine('setup')),
    [...scoreLines(theme, facts), ...problemLines(theme, facts)],
    ...shown.map((found) => findingBlock(theme, found, isVerbose)),
    ...linesBelow(theme, facts, shown.filter(({ severity }) => severity !== 'info').length),
  );
}
