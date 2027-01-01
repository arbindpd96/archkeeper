const OUTSIDE_START = /@(?:[~/\\]|[A-Za-z]:)/;
const OUTSIDE_TARGET = /^(?:[~/\\]|[A-Za-z]:)/;
const PARENT_SEGMENT = /(?:^|[/\\@])\.\.(?=[/\\@]|$)/;
const ENV_NAME = /\.env(?:rc)?(?![a-z0-9])/g;
const ENV_TEMPLATE = /^\.env\.(?:example|sample|template)(?=$|[/\\#])/;
// macOS and Windows fold names such as the long s (U+017F) onto ASCII letters, so ſettings.local.json opens
// settings.local.json. Kit paths are ASCII, so a non-ASCII name after an @ is refused rather than folded.
const NON_ASCII = /[^\x20-\x7E]/;
const PERSONAL_NAMES = ['settings.local.json', 'claude.local.md'];

// Claude Code cuts an import path at #, at a trailing escaped space, or where inline markdown ends, so a private
// name counts wherever it appears after the @, not only as the last name of the word.
function namesPrivateFile(text: string): boolean {
  if (PERSONAL_NAMES.some((name) => text.includes(name))) return true;
  for (const match of text.matchAll(ENV_NAME)) {
    if (!ENV_TEMPLATE.test(text.slice(match.index, match.index + 16))) return true;
  }
  return false;
}

function wordProblem(word: string): string | undefined {
  const at = word.indexOf('@');
  if (at === -1) return undefined;
  const imported = word.slice(at + 1);
  if (OUTSIDE_START.test(word) || PARENT_SEGMENT.test(imported)) {
    return 'holds an @ import of a file outside the project';
  }
  if (NON_ASCII.test(imported)) return 'holds an @ import with a non-ASCII name';
  // Windows can open .env by its 8.3 short name, such as ENV~1, and kit paths never hold a ~.
  if (imported.includes('~')) return 'holds an @ import with a ~, which Windows can read as a short name';
  return namesPrivateFile(imported.toLowerCase())
    ? 'holds an @ import of a secrets or personal file'
    : undefined;
}

/**
 * The project path an import names, relative to the importing file's folder as Claude Code resolves it, or undefined
 * for a path outside the project: an absolute, home or drive path, a `..` above the root, or any path with a
 * backslash, which Windows reads as a separator. Links are not followed.
 */
export function resolvedImport(folder: string, target: string): string | undefined {
  if (OUTSIDE_TARGET.test(target) || target.includes('\\')) return undefined;
  const parts: string[] = [];
  for (const part of [...folder.split('/'), ...target.split('/')]) {
    if (part === '..' && parts.length === 0) return undefined;
    if (part === '..') parts.pop();
    else if (part !== '' && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** A piece of a text, with where it starts there. */
export interface Segment {
  readonly start: number;
  readonly text: string;
}

/** What a text holds between its closed HTML comments; an unclosed one is text. */
export function uncommentedSegments(text: string): Segment[] {
  const kept: Segment[] = [];
  let from = 0;
  let start = text.indexOf('<!--');
  while (start !== -1) {
    const end = text.indexOf('-->', start + 4);
    if (end === -1) break;
    kept.push({ start: from, text: text.slice(from, start) });
    from = end + 3;
    start = text.indexOf('<!--', from);
  }
  kept.push({ start: from, text: text.slice(from) });
  return kept;
}

/** The text with every closed HTML comment cut out, as Claude Code reads it: `@.<!---->env` reads as `@.env`. */
export function withoutComments(text: string): string {
  return uncommentedSegments(text)
    .map((segment) => segment.text)
    .join('');
}

function firstProblem(text: string): string | undefined {
  for (const word of text.split(/(?<!\\)\s+/)) {
    const problem = wordProblem(word);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/**
 * Says why `text` holds an `@` import that the kit must never write, or returns undefined. Claude Code imports
 * `@path` wherever an `@` starts a text token in CLAUDE.md, after a space or right after inline markdown such as
 * a code span, once HTML comments are gone (reference §2.1), and loads project files with no prompt and no Read
 * deny rule. So an `@` followed by an outside path (home, root, drive or `..`) or by a `.env` name, CLAUDE.local.md
 * or the personal settings file anywhere in its word is refused, with and without comments. Each word, split at
 * whitespace that no `\` escapes, is checked once from its first `@`, so the check is linear.
 */
export function importProblem(text: string): string | undefined {
  return firstProblem(text) ?? firstProblem(withoutComments(text));
}
