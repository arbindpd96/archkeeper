import { parseJson } from '../json.js';
import { recordOf } from '../stack-profile.js';
import { compareText } from '../text.js';
import type { DoctorFinding, Severity } from './finding.js';
import { isPrivatePath } from './import-target.js';
import { type LoadGraph, loadGraph, loads } from './load-graph.js';
import type { MemoryView } from './view.js';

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
  /** The project's files with this name, from its walk; private names are left out. */
  readonly filesNamed: (name: string) => readonly string[];
  /** Whether an `@` word starts with a dependency's name, or `unknown` when package.json cannot be read. */
  readonly isDependency: (path: string) => boolean | 'unknown';
}

const DEPENDENCIES = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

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

/** Reads the project's memory files for the checks. */
export function checkContext(view: MemoryView): CheckContext {
  const names = once(() => byName(view));
  const dependencies = once(() => dependencyNames(view));
  return {
    view,
    graph: loadGraph(view),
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

/** Whether Claude Code loads a file at launch: surely, maybe, or as far as doctor can tell not at all. */
export function loading({ graph }: CheckContext, path: string): 'yes' | 'maybe' | 'no' {
  if (loads(graph.certain, path) || graph.roots.atLaunch.has(path)) return 'yes';
  return graph.blind || loads(graph.uncertain, path) ? 'maybe' : 'no';
}

/** An error where the import surely counts, and a warning on a route Claude Code may not follow (#42). */
export function errorIf(certain: boolean): Severity {
  return certain ? 'error' : 'warn';
}
