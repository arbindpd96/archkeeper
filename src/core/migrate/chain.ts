import { editDocument } from '../json-entries.js';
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

/**
 * The text in the current format: each step from version `from` on, in order. A text whose version is current,
 * newer or not a version comes back as it is, for the caller to accept or refuse.
 */
export function migrateText(text: string, from: unknown, { versionKey, steps }: FileFormat): string {
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1 || from > steps.length) return text;
  const bom = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const migrated = steps
    .slice(from - 1)
    .reduce(
      (current, step, index) => editDocument(step(current), [versionKey], from + index + 1),
      text.slice(bom.length),
    );
  return bom + migrated;
}
