import { parseJson } from '../json.js';
import { recordOf } from '../stack-profile.js';
import { compareText } from '../text.js';
import type { DoctorFinding, Severity } from './finding.js';
import { isPrivatePath } from './import-target.js';
import { type LoadGraph, loadGraph, loads, type Routes } from './load-graph.js';
import { AGENTS_FILES, MEMORY_FILES, type MemoryView } from './view.js';

/** A finding before git is asked about its paths. */
export type Draft = Pick<DoctorFinding, 'id' | 'severity' | 'problem' | 'why' | 'fix'> & {
  readonly file: string;
  readonly line: number | null;
  /** The missing path it is about: one that git ignores or that is built may exist on another machine. */
  readonly missing?: string;
};

/** What the memory-file checks share: the load graph, and what they look up only when a finding needs it. */
export interface CheckContext {
  readonly view: MemoryView;
  readonly graph: LoadGraph;
  /** Whether a rule, an AGENTS.md, a nested memory file or a file doctor could not read might load a file. */
  readonly maybeLoads: (path: string) => boolean;
  /** The project's files with this name, from its walk; private names are left out. */
  readonly filesNamed: (name: string) => readonly string[];
  /** Whether an `@` word starts with a dependency's name, or `unknown` when package.json cannot be read. */
  readonly isDependency: (path: string) => boolean | 'unknown';
}

const DEPENDENCIES = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const LAZY_NAMES: ReadonlySet<string> = new Set(['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md']);

function once<T>(make: () => T): () => T {
  let made: { readonly value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
}

/** The last name of a path. */
export function lastName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function byName(view: MemoryView): Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const file of view.walk().files) {
    if (isPrivatePath(file)) continue;
    const same = names.get(lastName(file));
    if (same === undefined) names.set(lastName(file), [file]);
    else same.push(file);
  }
  return names;
}

function dependencyNames(view: MemoryView): ReadonlySet<string> | undefined {
  if (view.real('package.json').kind === 'missing') return new Set();
  const text = view.read('package.json');
  const parsed = text === undefined ? undefined : parseJson(text);
  const manifest = parsed?.ok === true ? recordOf(parsed.value) : undefined;
  if (manifest === undefined) return undefined;
  return new Set(DEPENDENCIES.flatMap((key) => Object.keys(recordOf(manifest[key]) ?? {})));
}

// Claude Code loads a nested memory file only once it works in that folder, and the project's own at launch or never.
function lazyRoutes(view: MemoryView, graph: LoadGraph): Routes {
  const own: ReadonlySet<string> = new Set([...MEMORY_FILES, ...AGENTS_FILES, ...graph.roots.certain]);
  return graph.routesFrom(
    view.walk().files.filter((file) => LAZY_NAMES.has(lastName(file)) && !own.has(file)),
  );
}

/** Reads the project's memory files for the checks. */
export function checkContext(view: MemoryView): CheckContext {
  const names = once(() => byName(view));
  const dependencies = once(() => dependencyNames(view));
  const graph = loadGraph(view);
  const lazy = once(() => lazyRoutes(view, graph));
  return {
    view,
    graph,
    maybeLoads: (path) => {
      if (graph.blind || loads(graph.uncertain, path)) return true;
      const { capped, unread } = view.walk();
      return capped || unread.length > 0 || loads(lazy(), path);
    },
    filesNamed: (name) => names().get(name) ?? [],
    isDependency: (path) => {
      const [scope, name] = path.split('/', 2);
      if (scope === undefined || name === undefined || scope.startsWith('.')) return false;
      return dependencies()?.has(`@${scope}/${name}`) ?? 'unknown';
    },
  };
}

/** A file whose imports a check goes through, and whether they surely load. */
export interface ReadFile {
  readonly path: string;
  readonly certain: boolean;
}

/** The files reached within `hops` imports of a launch root or a rule, by path. */
export function filesWithin({ graph }: CheckContext, hops: number): ReadFile[] {
  const near = (path: string): boolean => (graph.certain.get(path)?.hop ?? Infinity) <= hops;
  const paths = [...graph.certain, ...graph.uncertain].filter(([, { hop }]) => hop <= hops);
  return [...new Set(paths.map(([path]) => path))]
    .sort(compareText)
    .map((path) => ({ path, certain: near(path) }));
}

/** Whether Claude Code surely loads a file at launch. */
export function surelyLoads({ graph }: CheckContext, path: string): boolean {
  return loads(graph.certain, path) || graph.roots.atLaunch.has(path);
}

/** An error where the import surely counts, and a warning on a route Claude Code may not follow (#42). */
export function errorIf(certain: boolean): Severity {
  return certain ? 'error' : 'warn';
}
