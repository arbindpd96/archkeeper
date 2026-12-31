import type { DoctorFinding } from '../doctor/finding.js';

/** What a finding of `inspect` is about, in the order the report lists them (ADR-0020). */
export const INSPECT_KINDS = ['runs', 'allows', 'sends', 'unknown', 'note'] as const;

/** A kind from {@link INSPECT_KINDS}. */
export type InspectKind = (typeof INSPECT_KINDS)[number];

/** Text of the inspected folder, escaped, masked and cut; only `shown.ts` makes one. */
export interface ShownText {
  readonly text: string;
  /** How many characters of the folder's text are left out, behind the end or inside a URL. */
  readonly cut: number;
  /** Set when the part left out of a URL in a command could start another command. */
  readonly hidesCommand?: true;
}

/**
 * One thing `inspect` found. Text of the folder goes into `file` and `text` alone: `problem`, `why` and `fix` are the
 * kit's own words, which the report prints as they are.
 */
export interface InspectFinding extends Pick<DoctorFinding, 'problem' | 'why' | 'fix'> {
  /** What was found in a word, such as `hook-command`. */
  readonly id: string;
  readonly kind: InspectKind;
  /** The path as the folder has it; the listing makes it printable. */
  readonly file: string;
  /** Counted from 1, or null when the finding is about no one line. */
  readonly line: number | null;
  readonly text?: ShownText;
  /** Whether it is a hook of the kit, byte for byte. */
  readonly kit: boolean;
}

/** Why a text could not be read exactly, in the kit's own words. */
export interface Unread {
  readonly ok: false;
  readonly line: number | null;
  /** The reason in a word, such as `two-readers`. */
  readonly reason: string;
  readonly problem: string;
}

/** A place that `inspect` did not check, which never counts as clean (ADR-0020, R5). */
export interface NotChecked extends Omit<Unread, 'ok'> {
  readonly file: string;
}
