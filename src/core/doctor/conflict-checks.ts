import { exampleTest } from '../merge3/conflict-example.js';
import {
  conflictProblem,
  linesBetween,
  type MarkedConflict,
  markedConflicts,
} from '../merge3/marked-conflict.js';
import { leftMarkers } from '../merge3/unresolved.js';
import { type CheckContext, type Draft, errorIf, filesWithin, type ReadFile } from './check-context.js';
import { kitBlockAt } from './kit-fix.js';
import { MAX_HOPS } from './load-graph.js';

/** The first line of the git conflict that a line of a text with LF endings is in, both counted from 1. */
export function conflictAround(lfText: string, line: number): number | undefined {
  return markedConflicts(lfText.split('\n')).find(({ first, last }) => first <= line && line <= last)?.first;
}

// The checks of the scripts and commands that a line names. Whoever resolves the conflict may delete that line.
const COMMAND_CHECKS: ReadonlySet<string> = new Set(['MEM-16', 'MEM-17', 'MEM-28', 'MEM-29']);

/** Leaves out the commands in an unresolved conflict, whose two sides MEM-18 already reports as one fault. */
export function withoutConflictCommands({ graph }: CheckContext, drafts: readonly Draft[]): Draft[] {
  const conflicts = new Set(
    drafts.filter(({ id }) => id === 'MEM-18').map(({ file, line }) => `${String(line)} ${file}`),
  );
  return drafts.filter(({ id, file, line }) => {
    if (conflicts.size === 0 || line === null || !COMMAND_CHECKS.has(id)) return true;
    return !conflicts.has(`${String(conflictAround(graph.file(file).lfText, line))} ${file}`);
  });
}

function resolution({ base, theirs }: MarkedConflict): string {
  if (base === undefined) return 'keep one side, delete the <<<<<<<, ======= and >>>>>>> lines, and commit.';
  const old = theirs - base < 2 ? '' : ` with the old text (${linesBetween(base, theirs)})`;
  return `keep what you want of both sides, delete the ||||||| line${old} and the <<<<<<<, ======= and >>>>>>> lines, and commit.`;
}

type Words = Pick<Draft, 'problem' | 'why' | 'fix'>;

function wholeWords(conflict: MarkedConflict, where: string): Words {
  return {
    problem: `${conflictProblem(conflict, where)}, so Claude reads both sides' instructions and the marker lines.`,
    why: 'the two sides may contradict each other.',
    fix: resolution(conflict),
  };
}

function leftWords(count: number, where: string): Words {
  const more = count === 1 ? '' : ` and ${String(count - 1)} more`;
  return {
    problem: `a marker line${more} of a conflict that update wrote is left in ${where}.`,
    why: 'Claude reads it as text, and update counts the conflict as unresolved.',
    fix: 'keep what you want of the lines around it, delete every marker line, and commit.',
  };
}

function findingsIn(context: CheckContext, { path, certain }: ReadFile): Draft[] {
  const { graph } = context;
  const { text, lfText, reading, lex } = graph.file(path);
  if (reading?.kind === 'skipped') return [];
  const lines = lfText.split('\n');
  const whole = markedConflicts(lines);
  const left = leftMarkers(lines, whole);
  if (whole.length + left.length === 0) return [];
  const isExample = exampleTest(text, lex);
  const draft = (line: number, words: (where: string) => Words): Draft => {
    const block = kitBlockAt(context, path, line);
    const where = block === undefined ? 'this file' : `the kit's block "${block.id}"`;
    const severity = errorIf(certain || graph.roots.uncertain.includes(path));
    return { id: 'MEM-18', severity, file: path, line, ...words(where) };
  };
  const [firstLeft] = left;
  return [
    ...whole
      .filter((one) => !isExample(one))
      .map((one) => draft(one.first, (where) => wholeWords(one, where))),
    ...(firstLeft === undefined ? [] : [draft(firstLeft, (where) => leftWords(left.length, where))]),
  ];
}

/**
 * MEM-18: a conflict that git or an update left in a file Claude Code loads, unless a code block shows all of it as an
 * example, and what is left of one that update wrote.
 */
export function conflictFindings(context: CheckContext): Draft[] {
  return filesWithin(context, MAX_HOPS).flatMap((file) => findingsIn(context, file));
}
