import { DEPENDENCY_FIELDS, PACKAGE_JSON, WORKSPACE_FILES } from '../detect-node.js';
import { parseJson } from '../json.js';
import { baseName, folderOf, joined } from '../paths.js';
import { recordOf } from '../stack-profile.js';
import { compareText } from '../text.js';
import type { Severity, Told } from './finding.js';
import { isPrivatePath } from './import-target.js';
import { type KitBlock, kitBlocks } from './kit-fix.js';
import { type LoadGraph, loadGraph, loads, MAX_HOPS, type Routes } from './load-graph.js';
import { memo, once } from './memo.js';
import { type Piece, piecesOf } from './pieces.js';
import { AGENTS_FILES, MEMORY_FILES, type MemoryView } from './view.js';

/** A finding before git is asked about its paths. */
export type Draft = Told & {
  readonly id: string;
  readonly file: string;
  readonly line: number | null;
  /** The path it says is wrong, as the file writes it. */
  readonly names?: string;
  /** The missing path it is about: one that git ignores or that is built may exist on another machine. */
  readonly missing?: string;
  /** Whether a finding whose `missing` path git ignores, or that is built, says nothing at all, not less. */
  readonly elsewhere?: 'drop' | 'keep';
  /** Of the findings with one key only the first is given, with the number of the others, such as `lines in this file`. */
  readonly group?: { readonly key: string; readonly others: string };
};

/** A draft before the check that looked at the line adds where it is. */
export type Unplaced = Omit<Draft, 'file' | 'line'>;

/** What a draft is about, the same for two checks that found one path on a line. Without a path, its id counts. */
export function subjectOf({ id, file, line, names }: Draft): string {
  return `${file} ${String(line)} ${names ?? id}`;
}

/** What the memory-file checks share: the load graph, and what they look up only when a finding needs it. */
export interface CheckContext {
  readonly view: MemoryView;
  readonly graph: LoadGraph;
  /** The {@link piecesOf} a memory file, by its path. */
  readonly pieces: (path: string) => readonly Piece[];
  /** The {@link kitBlocks} of a memory file, by its path. */
  readonly blocks: (path: string) => readonly KitBlock[];
  /** Whether a rule, an AGENTS.md, a nested memory file or a file doctor could not read might load a file. */
  readonly maybeLoads: (path: string) => boolean;
  /** The project's files with this name, from its walk; private names are left out. */
  readonly filesNamed: (name: string) => readonly string[];
  /** A file of the walk that has this path below another folder. */
  readonly fileBelow: (path: string) => string | undefined;
  /** What the files of a folder may be called for short: without an extension, or `a.js` for `a.ts`. */
  readonly shortNames: (folder: string) => ReadonlySet<string>;
  /** The package.json in a folder. */
  readonly manifest: (folder: string) => Manifest;
  /** Whether the project's root holds a workspace, whose packages have a package.json each. */
  readonly isWorkspace: () => boolean;
  /**
   * Whether an `@` word in a file starts with the name of a dependency of a package around it, or `unknown` when a
   * package.json cannot be read or another package of the workspace may have it.
   */
  readonly isDependency: (path: string, importer: string) => boolean | 'unknown';
}

/** What a package.json holds; one that is there and has no object to give is `unread`, never `absent`. */
export type Manifest = Readonly<Record<string, unknown>> | 'absent' | 'unread';

/** The memory file that only this machine has. */
export const LOCAL_MEMORY = 'CLAUDE.local.md';
const MEMORY_NAMES: ReadonlySet<string> = new Set(['CLAUDE.md', LOCAL_MEMORY, 'AGENTS.md']);

function byName(view: MemoryView): Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const file of view.walk().files) {
    if (isPrivatePath(file)) continue;
    const same = names.get(baseName(file));
    if (same === undefined) names.set(baseName(file), [file]);
    else same.push(file);
  }
  return names;
}

function backwards(text: string): string {
  return Array.from({ length: text.length }, (_, index) => text.charAt(text.length - 1 - index)).join('');
}

// Sorted from their ends, files with the same end are neighbours, so a search never goes through them all.
function belowFinder(view: MemoryView): CheckContext['fileBelow'] {
  const ends = once(() =>
    view
      .walk()
      .files.filter((file) => !isPrivatePath(file))
      .map(backwards)
      .sort(compareText),
  );
  return (path) => {
    const wanted = backwards(`/${path}`);
    let low = 0;
    let high = ends().length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (compareText(ends()[middle] ?? '', wanted) < 0) low = middle + 1;
      else high = middle;
    }
    const found = ends()[low];
    return found?.startsWith(wanted) === true ? backwards(found) : undefined;
  };
}

function shortNamesOf(names: readonly string[]): Set<string> {
  const short = new Set<string>();
  for (const name of names) {
    for (let dot = name.indexOf('.', 1); dot !== -1; dot = name.indexOf('.', dot + 1)) {
      short.add(name.slice(0, dot));
    }
    const script = /^(.+\.[cm]?)tsx?$/.exec(name)?.[1];
    if (script !== undefined) short.add(`${script}js`).add(`${script}jsx`);
  }
  return short;
}

function manifestIn(view: MemoryView, folder: string): Manifest {
  const file = joined(folder, PACKAGE_JSON);
  if (view.real(file).kind === 'missing') return 'absent';
  const text = view.read(file);
  const parsed = text === undefined ? undefined : parseJson(text);
  return (parsed?.ok === true ? recordOf(parsed.value) : undefined) ?? 'unread';
}

/** A folder and those above it, nearest first, up to the project's root. */
export function withFoldersAbove(folder: string): string[] {
  return folder === '' ? [''] : [folder, ...withFoldersAbove(folderOf(folder))];
}

// Claude Code loads a nested memory file only once it works in that folder, and the project's own at launch or never.
function lazyRoutes(view: MemoryView, graph: LoadGraph): Routes {
  const own: ReadonlySet<string> = new Set([...MEMORY_FILES, ...AGENTS_FILES, ...graph.roots.certain]);
  return graph.routesFrom(
    view.walk().files.filter((file) => MEMORY_NAMES.has(baseName(file)) && !own.has(file)),
  );
}

/** Reads the project's memory files for the checks; `forScore` as in {@link loadGraph}. */
export function checkContext(view: MemoryView, forScore = false): CheckContext {
  const names = once(() => byName(view));
  const manifest = memo((folder) => manifestIn(view, folder));
  const isWorkspace = once(() => {
    const root = manifest('');
    const files = view.list('');
    return (
      (typeof root === 'object' && 'workspaces' in root) ||
      WORKSPACE_FILES.some((file) => files.includes(file))
    );
  });
  const graph = loadGraph(view, forScore);
  const lazy = once(() => lazyRoutes(view, graph));
  return {
    view,
    graph,
    pieces: memo((path) => piecesOf(graph.memoryFile(path))),
    blocks: memo((path) => kitBlocks(path, graph.memoryFile(path).text)),
    maybeLoads: (path) => {
      if (graph.blind || loads(graph.uncertain, path)) return true;
      const { capped, unread } = view.walk();
      return capped || unread.length > 0 || loads(lazy(), path);
    },
    filesNamed: (name) => names().get(name) ?? [],
    fileBelow: belowFinder(view),
    shortNames: memo((folder) => shortNamesOf(view.list(folder))),
    manifest,
    isWorkspace,
    isDependency: (path, importer) => {
      const [scope, name] = path.split('/', 2);
      if (scope === undefined || name === undefined || scope.startsWith('.')) return false;
      const near = withFoldersAbove(folderOf(importer)).map(manifest);
      const names = (one: Manifest): boolean =>
        typeof one === 'object' &&
        DEPENDENCY_FIELDS.some((key) => Object.hasOwn(recordOf(one[key]) ?? {}, `@${scope}/${name}`));
      return near.some(names) || (near.includes('unread') || isWorkspace() ? 'unknown' : false);
    },
  };
}

/** A file whose imports a check goes through, and whether they surely load. */
export interface ReadFile {
  readonly path: string;
  readonly certain: boolean;
}

function filesWithin({ graph }: CheckContext, hops: number): ReadFile[] {
  const near = (path: string): boolean => (graph.certain.get(path)?.hop ?? Infinity) <= hops;
  const paths = [...graph.certain, ...graph.uncertain].filter(([, { hop }]) => hop <= hops);
  return [...new Set(paths.map(([path]) => path))]
    .sort(compareText)
    .map((path) => ({ path, certain: near(path) }));
}

/** The files that Claude Code loads or may load through launch roots, rules and their imports, by path. */
export function reachedFiles(context: CheckContext): ReadFile[] {
  return filesWithin(context, MAX_HOPS);
}

/** The {@link reachedFiles} whose own imports are followed too: all but those at the last hop. */
export function filesWithImports(context: CheckContext): ReadFile[] {
  return filesWithin(context, MAX_HOPS - 1);
}

/** Whether Claude Code surely loads a file at launch. */
export function surelyLoads({ graph }: CheckContext, path: string): boolean {
  return loads(graph.certain, path) || graph.roots.atLaunch.has(path);
}

/** Whether a file is written for Claude, not a document that one of its memory files imports. */
export function isMemoryFile({ graph: { roots } }: CheckContext, path: string): boolean {
  return MEMORY_NAMES.has(baseName(path)) || [...roots.certain, ...roots.uncertain].includes(path);
}

/** An error where the import surely counts, and a warning on a route Claude Code may not follow (#42). */
export function errorIf(certain: boolean): Severity {
  return certain ? 'error' : 'warn';
}
