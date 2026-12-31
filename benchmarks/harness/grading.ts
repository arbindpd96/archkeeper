import type { Check, GradeInput, Grader } from './types.js';

function assertChecks(checks: readonly Check[]): void {
  if (!Array.isArray(checks) || checks.length === 0) throw new Error('the grader returned no checks');
  const names = checks.map(({ name }: Check) => name);
  if (names.some((name) => typeof name !== 'string' || name === '')) throw new Error('a check has no name');
  if (new Set(names).size !== names.length) throw new Error('two checks share a name');
  if (checks.some(({ pass }) => typeof pass !== 'boolean')) throw new Error('a check has no yes or no');
}

/**
 * Grades a run and returns only each check's name and answer. It grades twice and throws when the answers differ,
 * so a grader that depends on time, chance or its own last run is caught (ADR-0018).
 */
export function gradeRun(grade: Grader, input: GradeInput): Check[] {
  const [first, second] = [grade(input), grade(input)];
  assertChecks(first);
  const checks = first.map(({ name, pass }) => ({ name, pass }));
  if (JSON.stringify(checks) !== JSON.stringify(second.map(({ name, pass }) => ({ name, pass })))) {
    throw new Error('the grader gave two different answers for one run');
  }
  return checks;
}
