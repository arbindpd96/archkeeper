import * as z from 'zod/mini';
import { type Brand, slugNames } from './brand.js';
import type { DoctorFinding } from './doctor/finding.js';
import { type FindTarget, isPrivatePath } from './doctor/import-target.js';
import { type FileProblem, memoryText } from './doctor/memory-file.js';
import type { FolderView } from './doctor/view.js';
import { blockProblem, kitImports, type Placed, withLf } from './fix-blocks.js';
import { HASH } from './hash.js';
import { resolvedImport } from './imports.js';
import { type Checked, checkSchema } from './issues.js';
import { parseJson } from './json.js';
import { locatedImports } from './memory-imports.js';
import { pathSafetyProblem } from './path-safety.js';
import { foldedPath, folderOf, relativePathProblem } from './paths.js';
import { findSecret, secretKinds } from './secrets.js';
import { isPrivateFileName } from './targets.js';
import { escapeUnprintable, UNPRINTABLE } from './text.js';

/** The format of a proposal and of a stored draft, which `fix` reads only in this version (ADR-0019). */
export const DRAFT_VERSION = 1;

/** The most bytes a proposal may have, which its reader enforces before it parses one. */
export const PROPOSAL_BYTES = 1_048_576;

/** The most drafts a proposal may have, and the most that may wait for `fix` in a project. */
export const MAX_DRAFTS = 100;
const FORMAT = 'the draft format';

const draftVersion = z.literal(DRAFT_VERSION, { error: `write ${String(DRAFT_VERSION)}` });
const draftFields = {
  file: z.string(),
  finding: z
    .string()
    .check(z.regex(/^MEM-\d{2}$/, { error: 'name a finding doctor reports in that file, such as MEM-12' })),
  old: z.string(),
  new: z.string(),
};
const proposalSchema = z.strictObject({
  draftVersion,
  drafts: z.array(z.strictObject(draftFields)).check(z.minLength(1), z.maxLength(MAX_DRAFTS)),
});
const storedSchema = z.strictObject({
  draftVersion,
  ...draftFields,
  baseHash: z.string().check(z.regex(HASH, { error: 'write a sha256 as 64 lowercase hex digits' })),
});

/** One change an agent drafts: the lines `old` of a file, which become `new`, to answer one finding. */
export type Draft = z.output<typeof proposalSchema>['drafts'][number];

/** A draft as the kit keeps it, with the sha256 of the exact bytes its file had. */
export type StoredDraft = z.output<typeof storedSchema>;

function readStrictly<Schema extends z.ZodMiniType>(schema: Schema, text: string): Checked<z.output<Schema>> {
  const json = parseJson(text);
  if (json.ok) return checkSchema(schema, json.value, FORMAT);
  // The JSON parser may quote a piece of the text in its message.
  return { ok: false, finding: { ...json.finding, problem: escapeUnprintable(json.finding.problem) } };
}

/** The drafts of a proposal's text, or what is wrong with it; no value is given back unescaped. */
export function readProposal(text: string): Checked<readonly Draft[]> {
  const read = readStrictly(proposalSchema, text);
  return read.ok ? { ok: true, data: read.data.drafts } : read;
}

/** The stored draft in a file's text, or what is wrong with it; the text is no more trusted than a proposal. */
export function readStoredDraft(text: string): Checked<StoredDraft> {
  return readStrictly(storedSchema, text);
}

/** What the checks of a draft need to know of the project. */
export interface FixProject {
  readonly view: FolderView;
  readonly find: FindTarget;
  /** Whether Claude Code may load a file, imports followed. */
  readonly loads: (file: string) => boolean;
  /** Whether a file is one the kit writes whole, even where the user edited it. */
  readonly kitOwns: (file: string) => boolean;
  readonly brand: Brand;
}

const MEMORY_NAME = /(?:^|\/)(?:AGENTS|CLAUDE(?:\.local)?)\.md$/;
const RULE_NAME = /(?:^|\/)\.claude\/rules\/.+\.md$/;
// A text file of another kind may be run or installed, as CMakeLists.txt and requirements.txt are.
const MARKDOWN_NAME = /\.md$/i;
const PACKAGE_FOLDER = /(?:^|\/)node_modules\//;
// Below .claude only rules and the memory files beside them hold nothing but text: a skill, an agent or a command
// can approve a tool.
const CLAUDE_TOOLS = /(?:^|\/)\.claude\/(?!rules\/)[^/]+\//;
// Where any tool may keep files that do more than instruct: dot-folders, and the folders of a Claude Code plugin.
const TOOL_FOLDER = /(?:^|\/)(?:\.[^/]*|skills|agents|commands|hooks|output-styles)\//;
const SKILL_FILE = /(?:^|\/)skill\.md$/;

function isMemoryText(file: string, loads: FixProject['loads']): boolean {
  const folded = foldedPath(file);
  if (CLAUDE_TOOLS.test(folded)) return false;
  if (MEMORY_NAME.test(file) || RULE_NAME.test(file)) return true;
  return MARKDOWN_NAME.test(file) && !TOOL_FOLDER.test(folded) && !SKILL_FILE.test(folded) && loads(file);
}

function kitProblem(file: string, { kitOwns, brand }: FixProject): string | undefined {
  const names = [brand, ...brand.legacySlugs.map(slugNames)];
  // At any depth, since a package of a workspace may have the kit too.
  const isBelow = (folder: string): boolean => `/${foldedPath(file)}`.includes(`/${foldedPath(folder)}/`);
  if (names.some(({ stateDir }) => isBelow(stateDir))) return "is in the kit's own state folder";
  if (kitOwns(file) || names.some(({ rulesDir }) => isBelow(rulesDir))) {
    return 'is written by the kit, whose update command repairs it';
  }
  return undefined;
}

function nameProblem(file: string, project: FixProject): string | undefined {
  const unsafe = pathSafetyProblem(file) ?? kitProblem(file, project);
  if (unsafe !== undefined) return unsafe;
  if (isPrivatePath(file)) return 'has a name that may hold secrets or personal settings';
  if (PACKAGE_FOLDER.test(foldedPath(file))) return 'is in node_modules, so it belongs to a package';
  return isMemoryText(file, project.loads)
    ? undefined
    : 'is not a memory file, a rule, or a Markdown file that one of them imports';
}

const TEXT_PROBLEMS: Readonly<Record<FileProblem, string>> = {
  oversized: 'is over 4 MiB',
  utf16: 'is not UTF-8 text',
  'not-utf8': 'is not UTF-8 text',
  unreadable: 'cannot be read',
};

/** The text of a file a fix may change, or why it may not, worded to follow the file's name. */
export type EditableFile = { readonly text: string } | { readonly problem: string };

/**
 * Whether a fix may change a file at all (ADR-0019): only a memory file, a rule or a Markdown file one of them imports,
 * at its real path, readable as UTF-8 and neither the kit's own nor a package's.
 */
export function editable(project: FixProject, file: string): EditableFile {
  const problem = nameProblem(file, project);
  if (problem !== undefined) return { problem };
  const real = project.view.real(file);
  if (real.kind === 'missing') return { problem: 'is not there' };
  if (!('path' in real) || real.path !== file) return { problem: 'is or runs through a link' };
  if (real.kind !== 'file') return { problem: 'is not a file' };
  const text = memoryText(project.view, file);
  return typeof text === 'string' ? { text } : { problem: TEXT_PROBLEMS[text.problem] };
}

// Where an index of the text with LF line ends is in the text itself.
function offsetAt(text: string, index: number): number {
  let offset = index;
  for (let at = text.indexOf('\r\n'); at !== -1 && at < offset; at = text.indexOf('\r\n', at + 2)) {
    offset += 1;
  }
  return offset;
}

function place(text: string, { old, new: added }: Draft): Placed | string {
  const wanted = withLf(old);
  if (wanted === '' && text !== '') return 'has an empty "old", which only an empty file takes';
  const lines = withLf(text);
  const first = lines.indexOf(wanted);
  if (first === -1) return 'has an "old" that is not in the file';
  if (wanted !== '' && lines.includes(wanted, first + 1)) {
    return 'has an "old" that is in the file more than once';
  }
  const start = offsetAt(text, first);
  const end = offsetAt(text, first + wanted.length);
  const replaced = text.slice(start, end);
  const isCrlf = (replaced.includes('\n') ? replaced : text).includes('\r\n');
  // A diff shows no line ends, so the person would not see one of the two forms change.
  if (isCrlf && /(?<!\r)\n/.test(replaced)) return 'changes lines that mix CRLF and LF line ends';
  const written = isCrlf ? withLf(added).replaceAll('\n', '\r\n') : withLf(added);
  return { start, end, after: text.slice(0, start) + written + text.slice(end) };
}

/** The text with a draft applied, in the text's own line ends, or undefined where `old` is not in it exactly once. */
export function applied(text: string, draft: Draft): string | undefined {
  const placed = place(text, draft);
  return typeof placed === 'string' ? undefined : placed.after;
}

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
 * several checks each on the text the earlier ones left. {@link editable} judges the file.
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

function byCheckAndFile(findings: readonly DoctorFinding[]): Map<string, DoctorFinding[]> {
  const groups = new Map<string, DoctorFinding[]>();
  for (const finding of findings) {
    const key = `${finding.id} ${finding.file ?? ''}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [finding]);
    else group.push(finding);
  }
  return groups;
}

/**
 * The findings that `before` has more of than `after`, by check and file: those a change answers or, the other way
 * round, those it causes. One that only reads differently, with a new number of lines, is not gone. Of several alike it
 * gives the first that is not where it was, since a change moves only what is below it.
 */
export function goneFindings(
  before: readonly DoctorFinding[],
  after: readonly DoctorFinding[],
): DoctorFinding[] {
  const left = byCheckAndFile(after);
  return [...byCheckAndFile(before)].flatMap(([key, found]) => {
    const others = [...(left.get(key) ?? [])];
    const fewer = Math.max(0, found.length - others.length);
    const unmatched = found.filter(({ problem, line }) => {
      const at = others.findIndex((other) => other.problem === problem && other.line === line);
      if (at !== -1) others.splice(at, 1);
      return at === -1;
    });
    return unmatched.slice(0, fewer);
  });
}
