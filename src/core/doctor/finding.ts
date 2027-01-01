/** How serious a finding is, most serious first: a definite defect, a likely mistake, or context (#42). */
export const SEVERITIES = ['error', 'warn', 'info'] as const;

/** A severity from {@link SEVERITIES}. */
export type Severity = (typeof SEVERITIES)[number];

/** Where a finding is: a project path with its line, counted from 1 with CRLF read as one line break, or neither. */
type FindingPlace =
  | {
      readonly file: string;
      /** Null when the finding is about no one line. */
      readonly line: number | null;
    }
  | {
      /** Null when the finding is about the machine, such as an old Node.js. */
      readonly file: null;
      readonly line: null;
    };

/** One thing doctor found, as its report prints it and `--json` emits it (#42). */
export type DoctorFinding = FindingPlace & {
  /** The check that found it, such as `MEM-01`. */
  readonly id: string;
  readonly severity: Severity;
  readonly problem: string;
  readonly why: string;
  /** One exact fix, which the user applies: doctor changes nothing. */
  readonly fix: string;
  /** Whether it is in a file that only this machine has, such as a gitignored `CLAUDE.local.md`, or depends on what this machine has installed. */
  readonly local: boolean;
};

/** What a finding says: what is wrong, why it matters and what to do. */
export type Words = Pick<DoctorFinding, 'problem' | 'why' | 'fix'>;

/** {@link Words} with how serious they are, for a check that adds its id and the place itself. */
export type Told = Words & Pick<DoctorFinding, 'severity'>;

/** doctor's exit code: 1 on any error, or on any warning under `--strict`, else 0. */
export function doctorExitCode(findings: readonly DoctorFinding[], strict: boolean): 0 | 1 {
  const fails = findings.some(({ severity }) => severity === 'error' || (strict && severity === 'warn'));
  return fails ? 1 : 0;
}
