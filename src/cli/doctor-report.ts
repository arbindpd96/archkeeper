import { type DoctorFinding, SEVERITIES, type Severity } from '../core/doctor/finding.js';
import { shown } from '../core/doctor/fix-text.js';
import { escapeUnprintable } from '../core/text.js';
import type { Reporter } from './init-report.js';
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
      fix: 'fix those above, then run doctor again.',
    })),
  ];
}

/**
 * The findings as doctor gives them, on the terminal and in `--json` (#42): the most serious first, at most
 * {@link MOST} of one check and severity, each file name escaped, cut when long and hidden when it looks like a
 * secret, since a hostile repository can name its files anything and hold any number of them.
 */
export function reportedFindings(findings: readonly DoctorFinding[]): DoctorFinding[] {
  return SEVERITIES.flatMap((severity) => capped(findings, severity)).map((finding) =>
    finding.file === null ? finding : { ...finding, file: shown(finding.file) },
  );
}

// The place comes first and as `file:line:`, which a terminal or an editor makes clickable (#42).
function findingLines({ id, file, line, local, ...words }: DoctorFinding): string[] {
  const place = file === null ? '' : `${file}:${line === null ? '' : `${String(line)}:`} `;
  return [
    `${place}${words.problem} (${id})${local ? ' (local)' : ''}`,
    `Why: ${words.why}`,
    `Try: ${words.fix}`,
  ].map(escapeUnprintable);
}

/** The report doctor prints (#42): each finding under its severity as its place, `Why:` and `Try:`, then the counts. */
export function findingReport(findings: readonly DoctorFinding[], paint: Reporter['paint']): string[] {
  const groups = SEVERITIES.map((severity) => ({
    heading: HEADINGS[severity],
    found: findings.filter((finding) => finding.severity === severity),
  }));
  const listed = groups.flatMap(({ heading: [title, style], found }) =>
    found.length === 0
      ? []
      : [paint(style, title), ...found.flatMap((finding) => [...findingLines(finding), ''])],
  );
  const counts = groups.map(
    ({ heading: [, , one, many], found }) => `${String(found.length)} ${found.length === 1 ? one : many}`,
  );
  return [...listed, `Found ${counts.join(', ')}.`];
}
