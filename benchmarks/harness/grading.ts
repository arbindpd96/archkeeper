import type { Check, GradeInput, Grader } from './types.js';

/** A grader that breaks the rules. Its message holds only our own words, so it may be published. */
export class GraderFault extends Error {
  override readonly name = 'GraderFault';
}

function assertChecks(checks: readonly Check[]): void {
  if (!Array.isArray(checks) || checks.length === 0) throw new GraderFault('the grader returned no checks');
  const names = checks.map(({ name }: Check) => name);
  if (names.some((name) => typeof name !== 'string' || name === '')) {
    throw new GraderFault('a check has no name');
  }
  if (new Set(names).size !== names.length) throw new GraderFault('two checks share a name');
  if (checks.some(({ pass }) => typeof pass !== 'boolean')) throw new GraderFault('a check has no yes or no');
}

/**
 * Grades a run and returns only each check's name and answer.
 * Grades twice and throws when the answers differ, as a grader that depends on time or chance would (ADR-0018).
 */
export function gradeRun(grade: Grader, input: GradeInput): Check[] {
  const [first, second] = [grade(input), grade(input)];
  assertChecks(first);
  const checks = first.map(({ name, pass }) => ({ name, pass }));
  if (JSON.stringify(checks) !== JSON.stringify(second.map(({ name, pass }) => ({ name, pass })))) {
    throw new GraderFault('the grader gave two different answers for one run');
  }
  return checks;
}
