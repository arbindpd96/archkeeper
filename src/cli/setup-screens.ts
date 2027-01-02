import type { Brand } from '../core/brand.js';
import { WORDS } from '../core/command-words.js';
import { type PathSummary, type PlanRow, rowsByFolder } from '../core/plan-summary.js';
import { BUILT, gate, UNBUILT } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { columnsOf, fold, shortened, toned } from './look/lines.js';
import type { Scene } from './look/motion.js';
import type { Theme } from './look/theme.js';

const LONGEST_FILE = 48;
/** All rows of the plan but the last two, which say what stays and how to undo it. */
const MOST_ROWS = 8;
/** The kit's own new files come first, and may not push what touches the user's off the screen. */
const MOST_NEW = 3;
const OWN_RECORDS = 'Only our own records change.';

/** How setup's screens name a number of files. */
export function fileCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'file' : 'files'}`;
}

/** The gate above the question about the size, which says what a token is. */
export function sizeGate(theme: Theme, brand: Brand): string[] {
  const inside = (room: Theme): string[] => [
    ...fold(room, 'Tokens: what Claude reads in every session.'),
    ...fold(room, 'You can change the size later.'),
  ];
  return gate(theme, { title: WORDS.setup, inside }, UNBUILT, brand);
}

/** What a plan does to the project's files, each path in one list. */
interface PlanFiles {
  readonly created: readonly PathSummary[];
  readonly extended: readonly PathSummary[];
  /** Files of the user's that stay, with the kit's version beside each. */
  readonly beside: readonly PathSummary[];
  readonly removed: readonly PathSummary[];
}

function removes({ ops }: PathSummary): boolean {
  return ops.some((op) => op.kind === 'delete' && op.entry === undefined);
}

function filesOf(summaries: readonly PathSummary[]): PlanFiles {
  const inGroup = (group: PathSummary['group']): PathSummary[] =>
    summaries.filter((summary) => summary.group === group);
  const changed = inGroup('modify');
  return {
    created: inGroup('create'),
    extended: changed.filter((summary) => !removes(summary)),
    beside: inGroup('conflict'),
    removed: changed.filter(removes),
  };
}

function planTitle({ created, extended, beside, removed }: PlanFiles): string {
  const fresh = created.length + beside.length;
  const lines = `${String(extended.length)} of yours ${extended.length === 1 ? 'gets' : 'get'} lines.`;
  if (extended.length === 0) {
    if (fresh > 0) return `${fileCount(fresh)} to write, all of them new.`;
    return removed.length > 0 ? `${fileCount(removed.length)} to remove.` : OWN_RECORDS;
  }
  return fresh === 0 ? lines : `${String(fresh)} new ${fresh === 1 ? 'file' : 'files'}, ${lines}`;
}

/** A row with the number of files it stands for, so that the rows left out can be counted. */
interface Counted extends Row {
  readonly files: number;
}

function newRow(theme: Theme, row: PlanRow): Counted {
  const label = { label: 'new', role: 'done' } as const;
  const name = (file: string, others = 0): string => shortened(theme, file, LONGEST_FILE - others);
  if (row.kind === 'folder') {
    const start = `${fileCount(row.count)} in `;
    return { ...label, files: row.count, text: `${start}${name(`${row.folder}/`, columnsOf(start))}` };
  }
  const [first = '', ...others] = row.kind === 'path' ? [row.summary.path] : row.names;
  const more = others.length === 0 ? '' : ` and ${String(others.length)} more`;
  return { ...label, files: 1 + others.length, text: `${name(first, columnsOf(more))}${more}` };
}

function fileRows(
  theme: Theme,
  files: readonly PathSummary[],
  { label, role = 'look' }: Pick<Row, 'label' | 'role'>,
  after = '',
): Counted[] {
  return files.map(({ path }) => {
    const text = `${shortened(theme, path, LONGEST_FILE - columnsOf(after))}${after}`;
    return { label, role, files: 1, text: toned(role, text) };
  });
}

function planRows(theme: Theme, files: PlanFiles): Row[] {
  const fresh = rowsByFolder('create', files.created).map((row) => newRow(theme, row));
  const yours = [
    ...fileRows(theme, files.removed, { label: 'removes', role: 'danger' }),
    ...fileRows(theme, files.extended, { label: 'add to' }),
    ...fileRows(theme, files.beside, { label: 'beside' }, ', yours stays'),
  ];
  const roomForNew = Math.max(MOST_NEW, MOST_ROWS - yours.length);
  const all = [...fresh.slice(0, roomForNew), ...yours, ...fresh.slice(roomForNew)];
  const shown = all.length > MOST_ROWS ? all.slice(0, MOST_ROWS - 1) : all;
  const left = all.slice(shown.length).reduce((sum, row) => sum + row.files, 0);
  return [
    ...shown,
    ...(left === 0 ? [] : [{ label: '', text: `and ${String(left)} more ${left === 1 ? 'file' : 'files'}` }]),
    { label: 'yours', text: 'your own lines stay as they are' },
    { label: 'undo', text: 'one command takes it out again' },
  ];
}

/** The plan as one gate: how many files, what happens to them in at most ten rows, and that it can be undone. */
export function planGate(theme: Theme, summaries: readonly PathSummary[], brand: Brand): string[] {
  const files = filesOf(summaries);
  const inside = (room: Theme): string[] => rows(room, planRows(room, files));
  return gate(theme, { title: planTitle(files), inside }, UNBUILT, brand);
}

/** What the last picture of the writing says: how many files are in place, and how many wait for a decision. */
export interface Written {
  readonly files: number;
  /** How many of them were there before, each of which gets a backup. */
  readonly replaced: number;
  readonly waiting: number;
}

/** The gate while setup writes, and once everything is in place. */
export function writingGate(theme: Theme, scene: Scene, written: Written, brand: Brand): string[] {
  const inside = (room: Theme): string[] =>
    scene.building === BUILT ? readyLines(room, written) : writingLines(room, scene, written);
  return gate(theme, { title: WORDS.setup, inside }, scene.building, brand);
}

function writingLines(theme: Theme, { done, label }: Scene, { files, replaced }: Written): string[] {
  const backup = replaced === 0 ? '' : `a backup of ${fileCount(replaced)} of yours`;
  const now = label === '' && done === 0 ? backup : label;
  return [
    ...fold(theme, `Writing  ${String(done)} of ${fileCount(files)}`),
    ...fold(theme, toned('quiet', shortened(theme, now, LONGEST_FILE))),
  ];
}

function readyLines(theme: Theme, { files, waiting }: Written): string[] {
  const { role, text } = badge(theme, 'done', 'Ready.');
  const wait = waiting === 1 ? '1 file waits' : `${String(waiting)} files wait`;
  return [
    ...fold(theme, [toned(role, text), ` ${fileCount(files)} in place.`]),
    ...(waiting === 0 ? [] : fold(theme, toned('look', `${wait} for your decision, see below`))),
  ];
}
