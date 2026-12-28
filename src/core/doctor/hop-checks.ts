import { type CheckContext, type Draft, lastName } from './check-context.js';
import { importAdvice, shown } from './fix-text.js';
import { type LoadGraph, loads, MAX_HOPS, type Routes } from './load-graph.js';
import type { FoundImport } from './memory-file.js';

const PROJECT_MEMORY = '.claude/CLAUDE.md';
const LAZY_NAMES: ReadonlySet<string> = new Set(['CLAUDE.md', 'CLAUDE.local.md']);

function chainTo(routes: Routes, path: string): string[] {
  const chain = [path];
  for (let from = routes.get(path)?.from; from !== undefined; from = routes.get(from)?.from) {
    chain.unshift(from);
  }
  return routes.get(chain[0] ?? '')?.hop === 0 ? chain : ['a CLAUDE.md above the project', ...chain];
}

/** Whether a rule, an AGENTS.md, a nested CLAUDE.md or a file doctor could not read might load a file. */
function maybeLoads({ view, graph }: CheckContext): (path: string) => boolean {
  let nested: Routes | undefined;
  return (path) => {
    if (graph.blind || loads(graph.uncertain, path)) return true;
    const { files, capped, unread } = view.walk();
    if (capped || unread.length > 0) return true;
    nested ??= graph.routesFrom(
      files.filter((file) => LAZY_NAMES.has(lastName(file)) && !graph.roots.certain.includes(file)),
    );
    return loads(nested, path);
  };
}

type Finding = Pick<Draft, 'severity' | 'problem' | 'why' | 'fix'>;

function tooFar(
  graph: LoadGraph,
  file: string,
  { import: one, target }: FoundImport,
  maybe: boolean,
): Finding {
  const chain = chainTo(graph.certain, file);
  const start = chain.find((path) => graph.certain.has(path)) ?? file;
  const ending = maybe
    ? 'so it may never load, unless a file outside this chain loads it.'
    : `so ${shown(target.named)} never loads.`;
  return {
    severity: maybe ? 'info' : 'error',
    problem: `@${shown(one.path)} is a fifth hop (${chain.map(shown).join(' > ')}), and Claude Code follows imports at most ${String(MAX_HOPS)} hops, ${ending}`,
    why: maybe
      ? 'doctor cannot tell whether a rule, a nested CLAUDE.md or a file it could not read loads it.'
      : 'none of its instructions reach Claude.',
    fix: importAdvice(start, target.named, `import it from ${shown(start)} instead: `),
  };
}

// Claude Code loads a file once, where it first meets it, so one first met at the last hop loses its own imports even
// where a shorter way to it comes later.
function metTooLate(file: string, { import: one, target }: FoundImport, surely: boolean): Finding {
  return {
    severity: surely ? 'error' : 'info',
    problem: `@${shown(one.path)} ${surely ? 'never loads' : 'may never load'}: Claude Code first meets ${shown(file)} ${String(MAX_HOPS)} hops down an earlier file's imports, where it follows no more of them.`,
    why: 'a file loads once, the first time it is reached, and its imports count from there.',
    fix: importAdvice('CLAUDE.md', target.named, 'import it from CLAUDE.md instead: '),
  };
}

/** MEM-05: an import past the hops Claude Code follows, whose file nothing else loads. */
export function hopFindings(context: CheckContext): Draft[] {
  const { graph } = context;
  const maybe = maybeLoads(context);
  const isLast = (path: string): boolean =>
    graph.certain.get(path)?.hop === MAX_HOPS || graph.inOrder.get(path) === MAX_HOPS;
  return [...graph.certain.keys()].filter(isLast).flatMap((file) => {
    // The one case that a run of Claude Code showed: CLAUDE.md's only way to `.claude/CLAUDE.md` is four hops long.
    const recorded = file === PROJECT_MEMORY && graph.routesFrom(['CLAUDE.md']).get(file)?.hop === MAX_HOPS;
    return graph.file(file).imports.flatMap((found): Draft[] => {
      const { path, kind } = found.target;
      if (kind !== 'file' || graph.roots.atLaunch.has(path) || graph.inOrder.has(path)) return [];
      const at = { id: 'MEM-05', file, line: found.import.line };
      if (!loads(graph.certain, path)) return [{ ...at, ...tooFar(graph, file, found, maybe(path)) }];
      if (graph.inOrder.get(file) !== MAX_HOPS) return [];
      return [{ ...at, ...metTooLate(file, found, recorded && !maybe(path)) }];
    });
  });
}
