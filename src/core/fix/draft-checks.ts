import { type FindTarget, isPrivatePath } from '../doctor/import-target.js';
import { resolvedImport } from '../imports.js';
import { locatedImports } from '../located-imports.js';
import { foldedPath, folderOf, relativePathProblem } from '../paths.js';
import { findSecret, secretKinds } from '../secrets.js';
import { isPrivateFileName } from '../targets.js';
import { UNPRINTABLE } from '../text.js';
import type { Draft } from './draft-format.js';
import type { FixProject } from './editable.js';
import { blockProblem, kitImports, type Placed, withLf } from './fix-blocks.js';
import { place } from './place.js';

// U+2800, the empty braille pattern, counts as a symbol but shows as a blank.
const HIDDEN = new RegExp(
  String.raw`(?![\n\t])[${UNPRINTABLE}\p{Default_Ignorable_Code_Point}\p{Cs}\u2800]`,
  'gu',
);
const EMOJI_STYLE = /(?<=\p{Extended_Pictographic})\uFE0F|\uFE0F(?=\u20E3)/gu;

function hiddenIn(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const [character] of withLf(text).replace(EMOJI_STYLE, '').matchAll(HIDDEN)) {
    found.set(character, (found.get(character) ?? 0) + 1);
  }
  return found;
}

/** Writes each hidden character of a line as its code point, such as `\u{200b}`, but not the mark of an emoji's style. */
export function escapeHidden(line: string): string {
  return line.replace(new RegExp(`(${EMOJI_STYLE.source})|${HIDDEN.source}`, 'gu'), (character, style) =>
    style === undefined ? `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}` : character,
  );
}

function hiddenProblem({ old, new: added }: Draft): string | undefined {
  const before = hiddenIn(old);
  const more = [...hiddenIn(added)].find(([character, count]) => count > (before.get(character) ?? 0));
  if (more === undefined) return undefined;
  const code = (more[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
  return `adds a character that nobody can see (U+${code})`;
}

// The kit keeps a draft's `old` on disk. Whole lines count, since an `old` that cuts a secret in half holds that half.
function secretTouched(text: string, { start, end }: Placed): string | undefined {
  const from = text.slice(0, start).lastIndexOf('\n') + 1;
  const to = text.indexOf('\n', Math.max(start, end - 1));
  return findSecret(text.slice(from, to === -1 ? text.length : to))?.name;
}

// A secret may also come together from the new text and what stands beside it on the line. The mark that lets a test
// fixture hold one counts for nothing here: an agent could write it.
function secretProblem(text: string, placed: Placed, { new: added }: Draft): string | undefined {
  const touched = secretTouched(text, placed);
  if (touched !== undefined) {
    return `changes a line with a likely secret (${touched}), so a person has to take that out by hand first`;
  }
  const { after } = placed;
  const before = new Set(text.split('\n'));
  const joined = after.split('\n').flatMap((line) => (before.has(line) ? [] : secretKinds(line)));
  const kind = findSecret(added)?.name ?? joined[0];
  return kind === undefined ? undefined : `holds a likely secret (${kind})`;
}

// Folders in which tools keep accounts and keys, whatever the file is called.
const ACCOUNT_FOLDER = /(?:^|\/)\.(?:git|ssh|aws|azure|docker|gnupg|kube)\//;

function isPrivateImport(name: string): boolean {
  return (
    isPrivatePath(name) ||
    ACCOUNT_FOLDER.test(foldedPath(name)) ||
    name.split('/').some((segment) => isPrivateFileName(segment))
  );
}

function importProblem(file: string, path: string, find: FindTarget): string | undefined {
  const target = resolvedImport(folderOf(file), path);
  const { kind } = find(file, path);
  if (target === undefined || kind === 'outside' || kind === 'linked-out') {
    return 'adds an import of a file outside the project';
  }
  // Compatibility forms, since macOS opens settings.local.json for a name with a long s (U+017F).
  const name = target.normalize('NFKC');
  if (kind === 'private' || isPrivateImport(name)) return 'adds an import of a private file';
  // Windows opens .env as ENV~1 and drops a dot or a space at the end of a name.
  return relativePathProblem(name) !== undefined || /~\d/.test(name)
    ? 'adds an import that can name another file on Windows'
    : undefined;
}

function importsProblem(
  file: string,
  text: string,
  { after }: Placed,
  { find, brand }: FixProject,
): string | undefined {
  const [before, now] = [locatedImports(text), locatedImports(after)];
  if (now.kind !== 'read') return 'leaves a file whose imports the kit cannot tell';
  const had = before.kind === 'read' ? before.imports : [];
  // Text above a block can switch its imports off, as an open code fence does, with every byte of the block kept.
  const kept = kitImports(file, after, now.imports, brand);
  if ([...kitImports(file, text, had, brand)].some((one) => !kept.has(one))) {
    return "stops Claude Code from reading an import between the kit's markers";
  }
  const known = new Set(had.map(({ path }) => path));
  for (const { path } of now.imports) {
    const problem = known.has(path) ? undefined : importProblem(file, path, find);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/**
 * Why a draft may not be applied to the text of its file, worded to follow "the draft", or undefined when it may
 * (ADR-0019). Two drafts that pass alone can make a marker, a secret or an import together, so a caller that applies
 * several checks each on the text the earlier ones left. `editable` judges the file.
 */
export function draftProblem(project: FixProject, draft: Draft, text: string): string | undefined {
  const { file } = draft;
  const placed = place(text, draft);
  if (typeof placed === 'string') return placed;
  if (placed.after === text) return 'changes nothing';
  return (
    hiddenProblem(draft) ??
    blockProblem(file, text, placed, project.brand) ??
    secretProblem(text, placed, draft) ??
    importsProblem(file, text, placed, project)
  );
}
