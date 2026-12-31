import { isRecord } from '../../../core/text.js';
import { MAX_CHECKED_SIZE, type TargetText } from './target.js';

// Characters the edits of one MultiEdit may scan, counted as they grow the text, and the time after which no further
// edit starts, both set with the 10-second hook timeout in mind (ADR-0015).
const MAX_REPLAY_WORK = 50_000_000;
const MAX_REPLAY_MS = 3_000;

/** One edit as the Edit and MultiEdit tools give it; every field is checked before it is used. */
export type Edit = unknown;

/** Every string the tool call would write into the file: content, new_string, edits and notebook source. */
export function writtenText(toolInput: Readonly<Record<string, unknown>>): string {
  const edits: readonly unknown[] = Array.isArray(toolInput.edits) ? toolInput.edits : [];
  const fields = [
    toolInput.content,
    toolInput.new_string,
    toolInput.new_source,
    ...edits.map((edit) => (isRecord(edit) ? edit.new_string : undefined)),
  ];
  return fields.filter((value): value is string => typeof value === 'string').join('\n');
}

/** The edits of an Edit or MultiEdit call, or null for a call that writes whole text. */
export function editsOf(toolInput: Readonly<Record<string, unknown>>): readonly Edit[] | null {
  if (Array.isArray(toolInput.edits)) return toolInput.edits as readonly unknown[];
  const isEdit = typeof toolInput.old_string === 'string' || typeof toolInput.new_string === 'string';
  return isEdit ? [toolInput] : null;
}

// How many characters of `search` match once one more is read, when `matched` did before it. `borders` holds, for each
// start of `search`, how many of its first characters are also its last.
function matchedWith(search: string, borders: Uint32Array, matched: number, next: number): number {
  let length = matched;
  while (length > 0 && search.charCodeAt(length) !== next) length = borders[length - 1] ?? 0;
  return search.charCodeAt(length) === next ? length + 1 : length;
}

function bordersOf(search: string): Uint32Array {
  const borders = new Uint32Array(search.length);
  for (let at = 1; at < search.length; at += 1) {
    borders[at] = matchedWith(search, borders, borders[at - 1] ?? 0, search.charCodeAt(at));
  }
  return borders;
}

// The text between the first copy of `search`, or all of them, as split() gives it. By Knuth, Morris and Pratt, so its
// time depends only on the two lengths.
function partsAround(text: string, search: string, isAll: boolean): string[] {
  if (search.length > text.length) return [text];
  const borders = bordersOf(search);
  const parts: string[] = [];
  let from = 0;
  let matched = 0;
  for (let at = 0; at < text.length && (isAll || parts.length === 0); at += 1) {
    matched = matchedWith(search, borders, matched, text.charCodeAt(at));
    if (matched < search.length) continue;
    parts.push(text.slice(from, at + 1 - matched));
    from = at + 1;
    matched = 0;
  }
  return [...parts, text.slice(from)];
}

/** Applies one edit as the Edit tool does: the result, or why it cannot. */
function applyEdit(text: string, edit: Edit): TargetText {
  if (!isRecord(edit) || typeof edit.old_string !== 'string' || typeof edit.new_string !== 'string') {
    return { cause: 'an edit has no old_string or new_string' };
  }
  if (edit.replace_all !== undefined && typeof edit.replace_all !== 'boolean') {
    return { cause: 'replace_all is not true or false' };
  }
  const search = edit.old_string.replaceAll('\r\n', '\n');
  const replacement = edit.new_string.replaceAll('\r\n', '\n');
  if (search === '') return text === '' ? { text: replacement } : { cause: 'an old_string is empty' };
  const parts = partsAround(text, search, edit.replace_all === true);
  return parts.length === 1
    ? { cause: 'an old_string is not in the file' }
    : { text: parts.join(replacement) };
}

function oldLength(edit: Edit): number {
  return isRecord(edit) && typeof edit.old_string === 'string' ? edit.old_string.length : 0;
}

/**
 * The text the edits leave behind, or why it cannot be known: early once the text is over the size cap, or the
 * characters the edits scan, counted as they grow the text, are over the work cap, or the time is up.
 */
export function editedText(text: string, edits: readonly Edit[]): TargetText {
  const deadline = performance.now() + MAX_REPLAY_MS;
  let result: TargetText = { text };
  let work = 0;
  for (const edit of edits) {
    if (!('text' in result)) return result;
    work += result.text.length + oldLength(edit);
    if (work > MAX_REPLAY_WORK || performance.now() > deadline) {
      return { cause: 'its edits are too many to replay in time' };
    }
    result = applyEdit(result.text, edit);
    if ('text' in result && result.text.length > MAX_CHECKED_SIZE) {
      return { cause: 'the edited file would be over 1 MB' };
    }
  }
  return result;
}
