import { npxLine, WORDS } from '../core/command-words.js';
import { SIZE_NOTE, TOO_LONG } from '../core/doctor/check-traits.js';
import { type DoctorFinding, SEVERITIES, type Severity } from '../core/doctor/finding.js';
import { shown } from '../core/doctor/fix-text.js';
import { memoryScore, type MemoryScore, nextFix, type ScoredMemory } from '../core/doctor/score.js';
import { escapeUnprintable } from '../core/text.js';
import type { Reporter } from './reporter.js';
import type { StyleFormat } from './output.js';

const HEADINGS: Record<Severity, readonly [title: string, style: StyleFormat, one: string, many: string]> = {
  error: ['Errors:', 'red', 'error', 'errors'],
  warn: ['Warnings:', 'yellow', 'warning', 'warnings'],
  info: ['Notes:', 'cyan', 'note', 'notes'],
};

/** The most findings of one check and severity a report holds. */
const MOST = 100;

function capped(findings: readonly DoctorFinding[], severity: Severity): DoctorFinding[] {
  const counts = new Map<string, number>();
  const kept = findings.filter((finding) => {
    if (finding.severity !== severity) return false;
    const count = (counts.get(finding.id) ?? 0) + 1;
    counts.set(finding.id, count);
    return count <= MOST;
  });
  const cut = [...counts].filter(([, count]) => count > MOST);
  return [
    ...kept,
    ...cut.map(([id, count]) => ({
      ...{ id, severity, file: null, line: null, local: false },
      problem: `this check found ${String(count - MOST)} more, which are not listed.`,
      why: 'a longer report hides what matters.',
      fix: `fix those above, then run ${npxLine('check')} again.`,
    })),
  ];
}

/**
 * The findings as doctor prints them and gives them in `--json`, the most serious first.
 * A hostile repository can hold any number of files, so there are at most {@link MOST} of one check and severity.
 * It can name them anything, so a name is escaped, cut when long and hidden when it looks like a secret.
 */
export function reportedFindings(findings: readonly DoctorFinding[]): DoctorFinding[] {
  return SEVERITIES.flatMap((severity) => capped(findings, severity)).map((finding) =>
    finding.file === null ? finding : { ...finding, file: shown(finding.file) },
  );
}

// `file:line:`, which a terminal makes clickable.
const placeOf = ({ file, line }: DoctorFinding): string =>
  file === null ? '' : `${file}:${line === null ? '' : `${String(line)}:`}`;

/** A finding of {@link reportedFindings} on three lines: its place and problem, `Why:` and `Try:`. */
export function findingLines(finding: DoctorFinding): [problem: string, why: string, fix: string] {
  const { id, local, problem, why, fix } = finding;
  const place = placeOf(finding);
  return [
    escapeUnprintable(`${place}${place === '' ? '' : ' '}${problem} (${id})${local ? ' (local)' : ''}`),
    escapeUnprintable(`Why: ${why}`),
    escapeUnprintable(`Try: ${fix}`),
  ];
}

// The fix stays in one piece, since people copy its command; so does the place, which may hold spaces.
function foldedLines(finding: DoctorFinding, fold: Reporter['fold']): string[] {
  const [problem, why, fix] = findingLines(finding);
  return [fold(problem, escapeUnprintable(placeOf(finding)).length), fold(why), fix];
}

/** Why there is no score, as the end of a sentence. */
export function whyNoScore({ partial }: MemoryScore): string {
  return partial
    ? `${WORDS.check} could read no shared memory file that loads at launch`
    : 'this folder has no shared memory file that loads at launch';
}

/** Whether the report lists a problem in a memory file that the score is not made of. */
function hasUncounted({ findings }: ScoredMemory, found: readonly DoctorFinding[]): boolean {
  const keyOf = ({ id, file, line }: DoctorFinding): string => JSON.stringify([id, file, line]);
  const counted = new Set(findings.filter(({ local }) => !local).map(keyOf));
  return found.some(
    (one) => one.severity !== 'info' && one.id.startsWith('MEM-') && !counted.has(keyOf(one)),
  );
}

/**
 * The score in words, with what to fix first and the score that gives.
 * `found` is every finding of doctor, not the capped list of the report.
 */
export function scoreText(scored: ScoredMemory, found: readonly DoctorFinding[]): string {
  const score = memoryScore(scored);
  const { value, partial } = score;
  const local = hasUncounted(scored, found)
    ? ' Problems that come from files only you have do not count.'
    : '';
  if (value === null) return `No score, since ${whyNoScore(score)}.${local}`;
  const next = nextFix(scored.findings);
  const caveat = `${partial ? ' It may be too high, since a part was not checked.' : ''}${local}`;
  if (next === undefined) return `Memory files score ${String(value)} of 100.${caveat}`;
  const { id, file, line } = next.finding;
  const place = file === null ? id : `${shown(file)}${line === null ? '' : `:${String(line)}`}`;
  const gain = next.value > value ? ` for ${String(next.value)}` : '';
  return escapeUnprintable(`Memory files score ${String(value)} of 100; fix ${place} first${gain}.${caveat}`);
}

/** The report doctor prints: each finding under its severity, then the counts and the score. */
export function findingReport(
  findings: readonly DoctorFinding[],
  { paint, fold }: Pick<Reporter, 'paint' | 'fold'>,
  score: string,
): string[] {
  const groups = SEVERITIES.map((severity) => ({
    heading: HEADINGS[severity],
    found: findings.filter((finding) => finding.severity === severity),
  }));
  const isLong = findings.some(({ id }) => id === TOO_LONG);
  // While no memory file is too long, their size needs no action, so it takes one line without `Why:` and `Try:`.
  const linesOf = (finding: DoctorFinding): string[] =>
    foldedLines(finding, fold).slice(0, finding.id === SIZE_NOTE && !isLong ? 1 : undefined);
  const listed = groups.flatMap(({ heading: [title, style], found }) =>
    found.length === 0 ? [] : [paint(style, title), ...found.flatMap((finding) => [...linesOf(finding), ''])],
  );
  const counts = groups.map(
    ({ heading: [, , one, many], found }) => `${String(found.length)} ${found.length === 1 ? one : many}`,
  );
  return [...listed, `Found ${counts.join(', ')}. ${score}`];
}
