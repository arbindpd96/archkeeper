import type { FindTarget } from './import-target.js';
import { targetFinder } from './import-target.js';
import { type LaunchRoots, launchRoots } from './launch-roots.js';
import { memo } from './memo.js';
import { type MemoryFile, memoryFiles, memoryText } from './memory-file.js';
import { type ProjectSettings, projectSettings } from './project-settings.js';
import type { MemoryView } from './view.js';

/** Claude Code follows imports up to this many hops from a file it loads at launch (reference §2.1). */
export const MAX_HOPS = 4;

/** The setting whose patterns make Claude Code leave out memory files, the project's own too (reference §2.1). */
export const EXCLUDES = 'claudeMdExcludes';

/** The shortest way a file is reached. */
export interface Route {
  /** The imports on the way, 0 for a launch root; one past {@link MAX_HOPS} is the first that never loads. */
  readonly hop: number;
  /** The file that imports it, or undefined for a root and for a file imported from above the project. */
  readonly from?: string | undefined;
}

/** A route to each file by its real path. */
export type Routes = ReadonlyMap<string, Route>;

/** What Claude Code loads of the project's memory files, as far as doctor can tell (#42). */
export interface LoadGraph {
  readonly targetOf: FindTarget;
  readonly memoryFile: (path: string) => MemoryFile;
  readonly roots: LaunchRoots;
  /** Over the imports that surely load, up to the first hop that does not. */
  readonly certain: Routes;
  /** From the rules and an AGENTS.md read by itself, whose imports may load. */
  readonly uncertain: Routes;
  /** The hop at which each file is first met in load order, where a file met again is not followed again. */
  readonly inOrder: ReadonlyMap<string, number>;
  readonly settings: readonly ProjectSettings[];
  /** Whether project settings leave out memory files by patterns, which doctor does not match, or may do so. */
  readonly excluding: boolean;
  /**
   * Whether doctor cannot tell all that loads, so that no file surely fails to load: a file that may hold more imports
   * could not be read, or the settings leave some out.
   */
  readonly blind: boolean;
  /** The routes from other files, such as a nested CLAUDE.md. */
  readonly routesFrom: (paths: readonly string[]) => Routes;
}

type Imports = (path: string) => readonly string[];

interface Step extends Route {
  readonly path: string;
}

function shortest(starts: readonly Step[], importsOf: Imports): Map<string, Route> {
  const routes = new Map<string, Route>();
  let level: Step[] = [];
  for (let hop = 0; hop <= MAX_HOPS + 1; hop += 1) {
    const next: Step[] = [];
    for (const { path, from } of [...level, ...starts.filter((start) => start.hop === hop)]) {
      if (routes.has(path)) continue;
      routes.set(path, { hop, from });
      if (hop > MAX_HOPS) continue;
      for (const target of importsOf(path)) next.push({ path: target, hop: hop + 1, from: path });
    }
    level = next;
  }
  return routes;
}

function loadOrder(starts: readonly Step[], importsOf: Imports): Map<string, number> {
  const met = new Map<string, number>();
  const visit = (path: string, hop: number): void => {
    if (met.has(path) || hop > MAX_HOPS) return;
    met.set(path, hop);
    for (const target of importsOf(path)) visit(target, hop + 1);
  };
  for (const { path, hop } of starts) visit(path, hop);
  return met;
}

// A file of the repository outside the project may import one back into it.
function hidesImports({ path, problem, reading, imports }: MemoryFile, { above }: LaunchRoots): boolean {
  if (problem !== undefined) return problem !== 'oversized';
  if (reading?.kind === 'unanalysed') return true;
  return imports.some(({ import: one, target: { kind } }) =>
    kind === 'outside' ? above.holds(path, one.path) : kind === 'linked-out' || kind === 'unreadable',
  );
}

/**
 * Builds the {@link LoadGraph} of a project, reading each memory file once. `forScore` takes a memory file whose name is
 * in the wrong letter case for the one it is meant to be, and lets no setting leave out a file.
 */
export function loadGraph(view: MemoryView, forScore = false): LoadGraph {
  const targetOf = targetFinder(view);
  const textOf = memo((path) => memoryText(view, path));
  const memoryFile = memoryFiles(textOf, targetOf);
  const roots = launchRoots(view, textOf, forScore);
  const importsOf: Imports = (path) =>
    memoryFile(path).imports.flatMap(({ target }) => (target.kind === 'file' ? [target.path] : []));
  const fromAbove = roots.above.imported.flatMap((path): Step[] => {
    const target = targetOf('', path);
    return target.kind === 'file' ? [{ path: target.path, hop: 1 }] : [];
  });
  const atRoot = (paths: readonly string[]): Step[] => paths.map((path) => ({ path, hop: 0 }));
  const starts = [...fromAbove, ...atRoot(roots.certain)];
  const certain = shortest(starts, importsOf);
  const uncertain = shortest(atRoot(roots.uncertain), importsOf);
  const followed = [...certain, ...uncertain].filter(([, { hop }]) => hop < MAX_HOPS);
  const settings = projectSettings(view);
  const excluding =
    !forScore && settings.some(({ readable, lineOf }) => !readable || lineOf(EXCLUDES) !== undefined);
  return {
    targetOf,
    memoryFile,
    roots,
    certain,
    uncertain,
    inOrder: loadOrder(starts, importsOf),
    settings,
    excluding,
    blind:
      excluding ||
      roots.above.unseen ||
      roots.unchecked.length > 0 ||
      followed.some(([path]) => hidesImports(memoryFile(path), roots)),
    routesFrom: (paths) => shortest(atRoot(paths), importsOf),
  };
}

/** The files on the shortest way to one, itself last. */
export function chainTo(routes: Routes, path: string): string[] {
  const chain = [path];
  for (let from = routes.get(path)?.from; from !== undefined; from = routes.get(from)?.from) {
    chain.unshift(from);
  }
  return routes.get(chain[0] ?? '')?.hop === 0 ? chain : ['a CLAUDE.md above the project', ...chain];
}

/** Whether a route is short enough for its file to load. */
export function loads(routes: Routes, path: string): boolean {
  return (routes.get(path)?.hop ?? Infinity) <= MAX_HOPS;
}
