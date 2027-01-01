import type { DoctorFinding } from '../doctor/finding.js';

function byCheckAndFile(findings: readonly DoctorFinding[]): Map<string, DoctorFinding[]> {
  const groups = new Map<string, DoctorFinding[]>();
  for (const finding of findings) {
    const key = `${finding.id} ${finding.file ?? ''}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [finding]);
    else group.push(finding);
  }
  return groups;
}

/**
 * The findings that `before` has more of than `after`, by check and file: those a change answers or, the other way
 * round, those it causes. One that only reads differently, with a new number of lines, is not gone. Of several alike it
 * gives the first that is not where it was, since a change moves only what is below it.
 */
export function goneFindings(
  before: readonly DoctorFinding[],
  after: readonly DoctorFinding[],
): DoctorFinding[] {
  const left = byCheckAndFile(after);
  return [...byCheckAndFile(before)].flatMap(([key, found]) => {
    const others = [...(left.get(key) ?? [])];
    const fewer = Math.max(0, found.length - others.length);
    const unmatched = found.filter(({ problem, line }) => {
      const at = others.findIndex((other) => other.problem === problem && other.line === line);
      if (at !== -1) others.splice(at, 1);
      return at === -1;
    });
    return unmatched.slice(0, fewer);
  });
}
