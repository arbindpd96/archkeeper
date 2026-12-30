import { parseTree } from 'jsonc-parser';
import type { Finding } from '../errors.js';
import { editDocument, repeatedKeyFinding } from '../json-entries.js';
import { BYTE_ORDER_MARK } from '../text.js';

/**
 * One format change (ADR-0014): a file's JSON text in one version, as the next version writes it. It must take any
 * JSON object, since an older file is not checked first, and edit in place, so what the user wrote stays. The chain
 * sets the version.
 */
export type FormatStep = (text: string) => string;

/** A file format: the key that holds its version, and the step out of each older version, oldest first. */
export interface FileFormat {
  readonly versionKey: string;
  readonly steps: readonly FormatStep[];
}

/** The text in the current format, or why it cannot be taken there. */
export type Migrated =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly finding: Finding };

// A step can meet a value no version allows, such as text where it edits an object, and the JSON editor then throws.
function stepsFrom(body: string, from: number, { versionKey, steps }: FileFormat): Migrated {
  try {
    const text = steps
      .slice(from - 1)
      .reduce((current, step, index) => editDocument(step(current), [versionKey], from + index + 1), body);
    return { ok: true, text };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const problem = `cannot be taken from format ${String(from)} to ${String(steps.length + 1)} (${why})`;
    const hint = 'restore the file from git, or correct the value the kit would not write, and run again';
    return { ok: false, finding: { location: '', problem, hint } };
  }
}

/**
 * The text in the current format: each step from version `from` on, in order. A text whose version is current,
 * newer or not a version comes back as it is, for the caller to accept or refuse. While a step is due, a key written
 * twice in one object is refused, since a step would change the first and every reader uses the last.
 */
export function migrateText(text: string, from: unknown, format: FileFormat): Migrated {
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1 || from > format.steps.length) {
    return { ok: true, text };
  }
  const bom = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const body = text.slice(bom.length);
  const finding = repeatedKeyFinding(body, parseTree(body));
  if (finding !== undefined) return { ok: false, finding };
  const migrated = stepsFrom(body, from, format);
  return migrated.ok ? { ok: true, text: bom + migrated.text } : migrated;
}
