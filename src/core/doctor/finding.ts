/** How serious a finding is, most serious first: a definite defect, a likely mistake, or context (#42). */
export const SEVERITIES = ['error', 'warn', 'info'] as const;

/** A severity from {@link SEVERITIES}. */
export type Severity = (typeof SEVERITIES)[number];

/** One thing doctor found, as its report prints it and `--json` emits it (#42). */
export interface DoctorFinding {
  /** The check that found it, such as `MEM-01`. */
  readonly id: string;
  readonly severity: Severity;
  /** The project path it is in, or null when it is about the machine, such as an old Node.js. */
  readonly file: string | null;
  /** The line it is on, counted from 1 with CRLF read as one line break, or null when it is about no one line. */
  readonly line: number | null;
  readonly problem: string;
  readonly why: string;
  /** One exact fix, which the user applies: doctor changes nothing. */
  readonly fix: string;
  /** Whether it is in a file that only this machine has, such as a gitignored `CLAUDE.local.md`. */
  readonly local: boolean;
}

/** doctor's exit code: 1 on any error, or on any warning under `--strict`, else 0. */
export function doctorExitCode(findings: readonly DoctorFinding[], strict: boolean): 0 | 1 {
  const fails = findings.some(({ severity }) => severity === 'error' || (strict && severity === 'warn'));
  return fails ? 1 : 0;
}
