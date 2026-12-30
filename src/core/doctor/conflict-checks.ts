import { BASE, END, OURS, THEIRS } from '../lock.js';
import { exampleTest } from '../merge3/conflict-example.js';
import { leftMarkers } from '../merge3/unresolved.js';
import { type CheckContext, type Draft, errorIf, filesWithin, type ReadFile } from './check-context.js';
import { kitBlockAt } from './kit-fix.js';
import { MAX_HOPS } from './load-graph.js';

/** The marker lines of one conflict, counted from 1; `base` is there only in git's diff3 styles, which update writes. */
interface Conflict {
  readonly first: number;
  readonly base?: number;
  readonly theirs: number;
  readonly last: number;
}

function conflictsIn(lines: readonly string[]): Conflict[] {
  const found: Conflict[] = [];
  let open: Partial<Conflict> = {};
  for (const [index, line] of lines.entries()) {
    const at = index + 1;
    const { first, theirs } = open;
    if (OURS.test(line)) open = { first: at };
    else if (first === undefined) continue;
    else if (theirs === undefined && BASE.test(line)) open = { ...open, base: at };
    else if (theirs === undefined && THEIRS.test(line)) open = { ...open, theirs: at };
    else if (theirs !== undefined && END.test(line)) {
      found.push({ ...open, first, theirs, last: at });
      open = {};
    }
  }
  return found;
}

/** The first line of the git conflict that a line of a text with LF endings is in, both counted from 1. */
export function conflictAround(lfText: string, line: number): number | undefined {
  return conflictsIn(lfText.split('\n')).find(({ first, last }) => first <= line && line <= last)?.first;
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

function between(first: number, last: number): string {
  if (last - first < 2) return 'nothing';
  return last - first === 2 ? `line ${String(first + 1)}` : `lines ${String(first + 1)}-${String(last - 1)}`;
}

function resolution({ base, theirs }: Conflict): string {
  if (base === undefined) return 'keep one side, delete the <<<<<<<, ======= and >>>>>>> lines, and commit.';
  const old = theirs - base < 2 ? '' : ` with the old text (${between(base, theirs)})`;
  return `keep what you want of both sides, delete the ||||||| line${old} and the <<<<<<<, ======= and >>>>>>> lines, and commit.`;
}

type Words = Pick<Draft, 'problem' | 'why' | 'fix'>;

function wholeWords(conflict: Conflict, where: string): Words {
  const { first, base, theirs, last } = conflict;
  return {
    problem: `an unresolved conflict is left in ${where} (yours: ${between(first, base ?? theirs)}, theirs: ${between(theirs, last)}), so Claude reads both sides' instructions and the marker lines.`,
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
  const whole = conflictsIn(lines);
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
