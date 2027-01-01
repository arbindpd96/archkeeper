import { parse } from 'jsonc-parser';
import { type BlockEdits, editBlocks } from './blocks-edit.js';
import { blockParts, tryParseBlocks } from './blocks-file.js';
import { BRAND, type Brand } from './brand.js';
import { resolvedImport } from './imports.js';
import { isRecord } from './json.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { skipsMemoryFile } from './memory-frontmatter.js';
import { memoryImports } from './memory-imports.js';
import { markerPattern, markerStyle, parseMarker } from './markers.js';
import { folderOf } from './paths.js';
import { isRenderedBlock, type RenderedEntry, type RenderTree } from './render-tree.js';
import { LOCAL_SETTINGS_FILE } from './targets.js';
import { splitBom, withoutBom } from './text.js';

const IMPORT_LINE = /^@\S+$/;
const KIT_LINE = '<!-- -->';
const LINE_END = /\r?\n$/;
const OUTSIDE_REASON = 'it may name a file outside the project';
/** Memory files Claude Code loads together with a file the kit writes (reference §2.1), so their imports count too. */
export const COMPANIONS: Readonly<Record<string, readonly string[]>> = { 'CLAUDE.md': ['.claude/CLAUDE.md'] };
/** Claude Code's settings files in a project: the shared one and the personal one. */
export const PROJECT_SETTINGS = [SETTINGS_FILE, LOCAL_SETTINGS_FILE];
/** An `@` import of the AGENTS.md beside the file; global, for `replace` and `matchAll`, never `test`. */
export const AGENTS_IMPORT = /@(?:\.\/)?AGENTS\.md(?=[\s#]|$)/g;

function importLines(entry: RenderedEntry): string[] {
  return entry.content.split('\n').filter((line) => line.trim() !== '');
}

function isImportBlock(entry: RenderedEntry): boolean {
  const lines = importLines(entry);
  return entry.strategy === 'blocks' && lines.length > 0 && lines.every((line) => IMPORT_LINE.test(line));
}

// The user's own text, with each line of the kit's blocks turned into an empty comment.
// Byte-order mark and line endings stay, since Claude Code finds frontmatter only before an LF.
function userText(text: string, brand: Brand): string {
  const pattern = markerPattern(brand);
  const { bom, body } = splitBom(text);
  let inBlock = false;
  const lines = body.split(/(?<=\n)/).map((line) => {
    const bare = line.replace(LINE_END, '');
    const marker = pattern.test(bare) ? parseMarker(bare, 'html', brand) : undefined;
    const kit = inBlock || marker !== undefined;
    if (marker !== undefined) inBlock = marker.edge === 'begin';
    return kit ? KIT_LINE + line.slice(bare.length) : line;
  });
  return bom + lines.join('');
}

// The two texts the file may have after the run, both without the import blocks being decided on.
// One has the kit's blocks as they are now, which a kept conflict leaves, and one has them as rendered.
// Undefined for broken markers, where the kit writes nothing.
function writtenTexts(
  path: string,
  text: string,
  entries: readonly RenderedEntry[],
  brand: Brand,
): string[] | undefined {
  const file = tryParseBlocks(path, text, brand);
  if (file === undefined) return undefined;
  const present = blockParts(file);
  const blocks = entries
    .filter(isRenderedBlock)
    .map((entry) => ({ id: entry.blockId, body: entry.content, imports: isImportBlock(entry) }));
  const remove = new Set(blocks.filter((block) => block.imports).map((block) => block.id));
  const others = blocks.filter((block) => !block.imports);
  const rendered: BlockEdits = {
    replace: new Map(others.filter(({ id }) => present.has(id)).map(({ id, body }) => [id, body])),
    remove,
    insert: others.filter(({ id }) => !present.has(id)),
  };
  const now: BlockEdits = { replace: new Map(), remove, insert: [] };
  return [now, rendered].map((edits) => editBlocks(file, edits, brand.markerPrefix));
}

function importedPaths(text: string, folder: string): Set<string> {
  return new Set(
    memoryImports(text).flatMap((target) => {
      const path = resolvedImport(folder, target);
      return path === undefined ? [] : [path];
    }),
  );
}

// An import counts only if each of these texts makes it. The user's text alone is not enough.
// A line of a kit block can open or close a code fence, and so switch off an import of the user's.
// Undefined for broken markers, where the kit writes nothing.
function viewsOf(
  path: string,
  text: string,
  entries: readonly RenderedEntry[],
  brand: Brand,
): string[] | undefined {
  const written = entries.length === 0 ? [text] : writtenTexts(path, text, entries, brand);
  return written === undefined ? undefined : [...new Set([userText(text, brand), ...written])];
}

function importsIn(path: string, views: readonly string[]): string[] {
  let found: string[] | undefined;
  for (const view of views) {
    const paths = importedPaths(view, folderOf(path));
    found = (found ?? [...paths]).filter((target) => paths.has(target));
    if (found.length === 0) return [];
  }
  return found ?? [];
}

/** Whether a settings file's text, comments allowed, sets `claudeMdExcludes`, which may drop project memory files. */
export function namesExcludes(text: string): boolean {
  const settings: unknown = parse(withoutBom(text), [], { allowTrailingComma: true });
  return isRecord(settings) && Object.hasOwn(settings, 'claudeMdExcludes');
}

/** The {@link COMPANIONS} of a file that surely load: none once a project settings file sets `claudeMdExcludes`. */
export function companionsOf(path: string, read: (path: string) => string | undefined): readonly string[] {
  const companions = COMPANIONS[path] ?? [];
  if (companions.length === 0) return [];
  // The patterns are not matched. Counting too few imports costs one redundant line.
  // Counting a file that Claude Code leaves out would mean AGENTS.md is never loaded.
  const excludes = PROJECT_SETTINGS.some((file) => {
    const text = read(file);
    return text !== undefined && namesExcludes(text);
  });
  return excludes ? [] : companions;
}

// Claude Code loads each file once. If CLAUDE.md's imports reach a companion at their last hop, its own are cut.
// So a companion counts only beside a CLAUDE.md with no `@` except in AGENTS.md imports.
// That needs no lexer, so it also holds for a CLAUDE.md the kit cannot read.
function importsOnlyAgents(view: string): boolean {
  return !view.replace(AGENTS_IMPORT, '').includes('@');
}

function importsMade(
  path: string,
  entries: readonly RenderedEntry[],
  read: (path: string) => string | undefined,
  brand: Brand,
): Set<string> {
  const text = read(path);
  const views = text === undefined || skipsMemoryFile(text) ? [] : viewsOf(path, text, entries, brand);
  if (views === undefined) return new Set();
  const companions = companionsOf(path, read);
  const companionImports = (views.every(importsOnlyAgents) ? companions : []).flatMap((file) => {
    const companion = read(file);
    return companion === undefined || skipsMemoryFile(companion) ? [] : importsIn(file, [companion]);
  });
  return new Set([...importsIn(path, views), ...companionImports]);
}

/**
 * Leaves out each rendered import block, such as `@AGENTS.md`, whose imports the user's own text already makes.
 * The user's text is that of the file and of its {@link companionsOf}. An import of a file outside the project never counts.
 * `read` gives a file's text, or undefined when it is absent or not a text file.
 */
export function withoutImportedBlocks(
  tree: RenderTree,
  read: (path: string) => string | undefined,
  brand: Brand = BRAND,
): RenderTree {
  const kept = new Map<string, readonly RenderedEntry[]>();
  for (const [path, entries] of tree) {
    const blocks = entries.filter(isImportBlock);
    const made =
      markerStyle(path) === 'html' && blocks.length > 0 ? importsMade(path, entries, read, brand) : new Set();
    const isMade = (line: string): boolean => {
      const target = resolvedImport(folderOf(path), line.slice(1));
      return target !== undefined && made.has(target);
    };
    const left = entries.filter((entry) => !blocks.includes(entry) || !importLines(entry).every(isMade));
    if (left.length > 0) kept.set(path, left);
  }
  return kept;
}

/** A kit import block left out, with the reason its import was refused. */
export interface RefusedImport {
  readonly file: string;
  readonly target: string;
  readonly reason: string;
}

/**
 * Leaves out each rendered import block with an import that `refusal` gives a reason against, and lists them.
 * An import that may name a file outside the project is always refused; `refusal` never sees it.
 */
export function withoutRefusedImports(
  tree: RenderTree,
  refusal: (target: string, file: string) => string | undefined,
): { readonly tree: RenderTree; readonly refused: readonly RefusedImport[] } {
  const kept = new Map<string, readonly RenderedEntry[]>();
  const found: RefusedImport[] = [];
  for (const [path, entries] of tree) {
    const refusedIn = (entry: RenderedEntry): RefusedImport[] => {
      if (markerStyle(path) !== 'html' || !isImportBlock(entry)) return [];
      return importLines(entry).flatMap((line) => {
        const target = resolvedImport(folderOf(path), line.slice(1));
        if (target === undefined) return [{ file: path, target: line.slice(1), reason: OUTSIDE_REASON }];
        const reason = refusal(target, path);
        return reason === undefined ? [] : [{ file: path, target, reason }];
      });
    };
    const left = entries.filter((entry) => {
      const refusals = refusedIn(entry);
      found.push(...refusals);
      return refusals.length === 0;
    });
    if (left.length > 0) kept.set(path, left);
  }
  return { tree: kept, refused: found };
}
