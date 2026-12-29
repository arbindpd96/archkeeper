import { type CheckContext, type Draft, filesWithin, surelyLoads } from '../check-context.js';
import { shown } from '../fix-text.js';
import { MAX_HOPS } from '../load-graph.js';
import { plainLines } from './plain-lines.js';

const LEAST_LINES = 3;
const LEAST_LENGTH = 40;
/** A heading, a table row, an import, or a link on its own, which files share for good reasons. */
const SHARED = /^(?:[#|@]|!?\[[^\]]*\]\()/;

/** What a file shares with one that came before it: the lines, and where the first of them is. */
interface Shared {
  readonly line: number;
  readonly texts: Set<string>;
}

function sharedWith(
  context: CheckContext,
  file: string,
  firstIn: Map<string, string>,
): ReadonlyMap<string, Shared> {
  const shared = new Map<string, Shared>();
  for (const { text, line } of plainLines(context, file)) {
    const words = text.trim().replace(/^(?:[-*+]|\d{1,9}[.)])\s+/, '');
    if (words.length < LEAST_LENGTH || SHARED.test(words)) continue;
    const first = firstIn.get(words);
    if (first === undefined) firstIn.set(words, file);
    else if (first !== file) {
      const known = shared.get(first) ?? { line, texts: new Set() };
      known.texts.add(words);
      shared.set(first, known);
    }
  }
  return shared;
}

/** MEM-35: several long lines that stand in two files Claude Code loads together. */
export function repeatHeuristic(context: CheckContext): Draft[] {
  const firstIn = new Map<string, string>();
  return filesWithin(context, MAX_HOPS)
    .filter(({ path }) => surelyLoads(context, path))
    .flatMap(({ path: file }) =>
      [...sharedWith(context, file, firstIn)]
        .filter(([, { texts }]) => texts.size >= LEAST_LINES)
        .map(([first, { line, texts }]) => ({
          id: 'MEM-35',
          severity: 'info',
          file,
          line,
          problem: `${String(texts.size)} lines from here on are also in ${shown(first)}, and both files load in every session.`,
          why: 'each copy costs context, and the two drift apart once someone edits only one.',
          fix: 'keep the lines in one of the two files.',
        })),
    );
}
