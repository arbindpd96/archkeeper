import { BASE, END, OURS, THEIRS } from '../lock.js';
import { type CheckContext, type Draft, errorIf, filesWithin } from './check-context.js';
import { kitBlockAt } from './kit-fix.js';
import { MAX_HOPS } from './load-graph.js';

/** The marker lines of one conflict, counted from 1; `base` is there only in git's diff3 styles, which update writes. */
interface Conflict {
  readonly ours: number;
  readonly base?: number;
  readonly theirs: number;
  readonly end: number;
}

function conflictsIn(lines: readonly string[]): Conflict[] {
  const found: Conflict[] = [];
  let open: Partial<Conflict> = {};
  for (const [index, line] of lines.entries()) {
    const at = index + 1;
    const { ours, theirs } = open;
    if (OURS.test(line)) open = { ours: at };
    else if (ours === undefined) continue;
    else if (theirs === undefined && BASE.test(line)) open = { ...open, base: at };
    else if (theirs === undefined && THEIRS.test(line)) open = { ...open, theirs: at };
    else if (theirs !== undefined && END.test(line)) {
      found.push({ ...open, ours, theirs, end: at });
      open = {};
    }
  }
  return found;
}

function between(first: number, last: number): string {
  if (last - first < 2) return 'nothing';
  return last - first === 2 ? `line ${String(first + 1)}` : `lines ${String(first + 1)}-${String(last - 1)}`;
}

function resolution({ base, theirs }: Conflict): string {
  if (base === undefined) return 'keep one side, delete the <<<<<<<, ======= and >>>>>>> lines, and commit.';
  const old = theirs - base < 2 ? '' : ` with the old text (${between(base, theirs)})`;
  return `keep what you want of both sides, delete the ||||||| line${old} and the <<<<<<<, ======= and >>>>>>> lines, and commit.`;
}

/**
 * MEM-18: a conflict that git or an update left in a file Claude Code loads, unless a code block shows all of it as an
 * example.
 */
export function conflictFindings(context: CheckContext): Draft[] {
  const { graph } = context;
  return filesWithin(context, MAX_HOPS).flatMap(({ path, certain }): Draft[] => {
    const { lfText, reading } = graph.file(path);
    if (reading?.kind === 'skipped' || !lfText.includes('<<<<<<<')) return [];
    const code = context.pieces(path).filter(({ kind }) => kind === 'code');
    const isExample = ({ ours, end }: Conflict): boolean =>
      code.some((piece) => piece.line <= ours && end < piece.line + piece.text.split('\n').length);
    return conflictsIn(lfText.split('\n'))
      .filter((one) => !isExample(one))
      .map((one) => {
        const { ours, base, theirs, end } = one;
        const block = kitBlockAt(context, path, ours);
        const where = block === undefined ? 'this file' : `the kit's block "${block.id}"`;
        return {
          id: 'MEM-18',
          severity: errorIf(certain || graph.roots.uncertain.includes(path)),
          file: path,
          line: ours,
          problem: `an unresolved conflict is left in ${where} (yours: ${between(ours, base ?? theirs)}, theirs: ${between(theirs, end)}), so Claude reads both sides' instructions and the marker lines.`,
          why: 'the two sides may contradict each other.',
          fix: resolution(one),
        };
      });
  });
}
