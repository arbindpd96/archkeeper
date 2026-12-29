import { describe, expect, it } from 'vitest';
import { type DoctorFinding, doctorExitCode, type Severity } from '../src/core/doctor/finding.js';

function findingsOf(severities: readonly Severity[]): DoctorFinding[] {
  return severities.map((severity) => ({
    id: 'MEM-01',
    severity,
    file: 'CLAUDE.md',
    line: 1,
    problem: 'a problem',
    why: 'a reason',
    fix: 'a fix',
    local: false,
  }));
}

describe('doctorExitCode', () => {
  it.each<readonly [found: readonly Severity[], plain: 0 | 1, strict: 0 | 1]>([
    [[], 0, 0],
    [['info'], 0, 0],
    [['info', 'warn'], 0, 1],
    [['info', 'warn', 'error'], 1, 1],
    [['error'], 1, 1],
  ])('gives for %j the code %i, and %i under --strict', (found, plain, strict) => {
    expect(doctorExitCode(findingsOf(found), false)).toBe(plain);
    expect(doctorExitCode(findingsOf(found), true)).toBe(strict);
  });
});

describe('DoctorFinding', () => {
  it('has no line without a file', () => {
    const [finding] = findingsOf(['info']);
    // @ts-expect-error -- a finding about the machine is on no line
    const placeless: DoctorFinding = { ...finding, id: 'node', file: null, line: 3 };
    expect(placeless.file).toBeNull();
  });
});
