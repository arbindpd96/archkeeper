import { PROJECT_SETTINGS } from '../import-blocks.js';
import { type CheckContext, checkContext, LOCAL_MEMORY } from './check-context.js';
import type { DoctorFinding } from './finding.js';
import { loads } from './load-graph.js';
import type { ScoredMemory } from './score.js';
import { AGENTS_FILES, MEMORY_FILES, type MemoryView } from './view.js';

/** What the checks find in the memory files, for the report and for the score. */
export interface MemoryReport {
  readonly findings: readonly DoctorFinding[];
  readonly scored: ScoredMemory;
}

/** The memory and settings files that are there and that a teammate does not get from git. */
function onlyHere({ view, graph }: CheckContext): Set<string> {
  const files = [...MEMORY_FILES, ...AGENTS_FILES, ...PROJECT_SETTINGS, ...graph.roots.rules.paths];
  const there = files.filter((file) => view.real(file).kind !== 'missing');
  const { ignored } = view.ignored(there);
  return new Set(there.filter((file) => file === LOCAL_MEMORY || ignored.has(file)));
}

function without(view: MemoryView, hidden: ReadonlySet<string>): MemoryView {
  const shownIn = (folder: string, names: readonly string[]): string[] =>
    names.filter((name) => !hidden.has(folder === '' ? name : `${folder}/${name}`));
  return {
    ...view,
    list: (folder) => shownIn(folder, view.list(folder)),
    listing: (folder) => {
      const listing = view.listing(folder);
      return listing.kind === 'listed' ? { ...listing, names: shownIn(folder, listing.names) } : listing;
    },
    real: (path) => {
      const real = view.real(path);
      return hidden.has(path) || ('path' in real && hidden.has(real.path)) ? { kind: 'missing' } : real;
    },
    walk: () => {
      const walk = view.walk();
      return { ...walk, files: walk.files.filter((file) => !hidden.has(file)) };
    },
  };
}

function isRead({ graph }: CheckContext): boolean {
  const atLaunch = [...graph.certain.keys()].filter((path) => loads(graph.certain, path));
  return [...atLaunch, ...graph.roots.atLaunch].some((path) => graph.file(path).reading?.kind === 'read');
}

/**
 * Runs the checks on the project as it is here and, where that can differ, once more for the score: without the files
 * that git ignores, so that teammates get one score, and with each finding as serious as it is before
 * `claudeMdExcludes` or a name in the wrong letter case makes it milder.
 */
export function memoryReport(
  view: MemoryView,
  check: (context: CheckContext) => DoctorFinding[],
): MemoryReport {
  const context = checkContext(view);
  const findings = check(context);
  const hidden = onlyHere(context);
  const { excluding, roots } = context.graph;
  if (hidden.size === 0 && !excluding && roots.misspelled.length === 0) {
    return { findings, scored: { findings, isRead: isRead(context) } };
  }
  const shared = checkContext(without(view, hidden), true);
  return { findings, scored: { findings: check(shared), isRead: isRead(shared) } };
}
