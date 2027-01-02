import type { Brand } from '../core/brand.js';
import { WORDS } from '../core/command-words.js';
import { type PathSummary, type PlanRow, rowsByFolder } from '../core/plan-summary.js';
import { BUILT, gate, mark, UNBUILT } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { columnsOf, fold, shortened, toned } from './look/lines.js';
import type { Scene } from './look/motion.js';
import type { Theme } from './look/theme.js';
import { countOf } from './plan-rows.js';

const LONGEST_FILE = 48;
const LONGEST_FOLDER = 24;
/** All rows of the plan but the last ones, which say what stays and how to undo it. */
const MOST_ROWS = 8;
/** The kit's own new files come first, and may not push what touches the user's off the screen. */
const MOST_NEW = 3;
const OWN_RECORDS = 'only our own records change';
/** Where an answer with its number of tokens no longer fits on one line. */
const ROOMY = 72;

/** Whether the answers about the size have room for their tokens. */
export function showsTokens(theme: Theme): boolean {
  return theme.width >= ROOMY;
}

/** The first line of a setup that asks for no size: which command runs, and in which folder. */
export function setupMark(theme: Theme, folder: string, brand: Brand): string[] {
  return mark(theme, WORDS.setup, shortened(theme, folder, LONGEST_FOLDER), brand);
}

/** The gate above the question about the size, with the folder that setup is about to write to. */
export function sizeGate(theme: Theme, folder: string, brand: Brand): string[] {
  const inside = (room: Theme): string[] => [
    ...fold(room, 'Medium suits most projects. You can change it later.'),
    ...(showsTokens(theme) ? fold(room, 'Tokens count what Claude reads when a session starts.') : []),
  ];
  const where = folder === '' ? '' : ` in ${shortened(theme, folder, LONGEST_FOLDER)}`;
  return gate(theme, { title: `${WORDS.setup}${where}`, inside }, UNBUILT, brand);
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
  const lines = `${String(extended.length)} of yours ${extended.length === 1 ? 'gets' : 'get'} lines`;
  const news = `${String(fresh)} new ${fresh === 1 ? 'file' : 'files'}`;
  if (extended.length > 0) return fresh === 0 ? lines : `${news}, ${lines}`;
  if (fresh > 0) return news;
  return removed.length > 0 ? `${countOf(removed.length)} to remove` : OWN_RECORDS;
}

/** A row with the number of files it stands for, so that the rows left out can be counted. */
interface Counted extends Row {
  readonly files: number;
}

const NOTES = ['AGENTS.md', 'CLAUDE.md'];

/** What the new files of one row are for; nothing where the row cannot tell. */
function purposeOf(row: PlanRow, created: readonly PathSummary[]): string {
  if (row.kind === 'root') {
    return NOTES.some((file) => row.names.includes(file)) ? ': what Claude should know' : '';
  }
  if (row.kind === 'path') return '';
  if (row.folder === 'docs') return ': notes for you and Claude';
  const holds = (part: string): boolean => created.some(({ path }) => path.includes(part));
  const parts = [...(holds('/guard-') ? ['guards'] : []), ...(holds('/skills/') ? ['skills'] : [])];
  return row.folder === '.claude' && parts.length > 0 ? `: ${parts.join(' and ')}` : '';
}

function newRow(theme: Theme, row: PlanRow, created: readonly PathSummary[]): Counted {
  const label = { label: 'New', role: 'done' } as const;
  const name = (file: string, others = 0): string => shortened(theme, file, LONGEST_FILE - others);
  const purpose = purposeOf(row, created);
  if (row.kind === 'folder') {
    const start = `${countOf(row.count)} in `;
    const text = `${start}${name(`${row.folder}/`, columnsOf(start))}${purpose}`;
    return { ...label, files: row.count, text };
  }
  if (row.kind === 'path') return { ...label, files: 1, text: name(row.summary.path) };
  const isNote = (file: string): boolean => NOTES.includes(file);
  const ordered = [...row.names.filter(isNote), ...row.names.filter((file) => !isNote(file))];
  const first = ordered.slice(0, Math.max(1, ordered.filter(isNote).length));
  const others = ordered.length - first.length;
  const more = others === 0 ? '' : ` and ${String(others)} more`;
  const text = `${name(first.join(', '), columnsOf(more))}${more}${purpose}`;
  return { ...label, files: ordered.length, text };
}

function fileRows(
  theme: Theme,
  files: readonly PathSummary[],
  { label, role }: Pick<Row, 'label' | 'role'>,
  after = '',
): Counted[] {
  return files.map(({ path }) => {
    const text = `${shortened(theme, path, LONGEST_FILE)}${after}`;
    return { label, files: 1, text, ...(role === undefined ? {} : { role }) };
  });
}

function rowsOfYours(theme: Theme, { removed, extended, beside }: PlanFiles): Counted[] {
  return [
    ...fileRows(theme, removed, { label: 'Gone', role: 'danger' }),
    ...fileRows(theme, extended, { label: 'Changed', role: 'look' }, ': our lines come in, yours stay'),
    ...fileRows(theme, beside, { label: 'Kept', role: 'look' }, ': yours stays, ours is next to it'),
  ];
}

function planRows(theme: Theme, files: PlanFiles, git: string | undefined): Row[] {
  const fresh = rowsByFolder('create', files.created).map((row) => newRow(theme, row, files.created));
  const yours = rowsOfYours(theme, files);
  const roomForNew = Math.max(MOST_NEW, MOST_ROWS - yours.length);
  const all = [...fresh.slice(0, roomForNew), ...yours, ...fresh.slice(roomForNew)];
  const shown = all.length > MOST_ROWS ? all.slice(0, MOST_ROWS - 1) : all;
  const left = all.slice(shown.length).reduce((sum, row) => sum + row.files, 0);
  return [
    ...shown,
    ...(left === 0 ? [] : [{ label: '', text: `and ${String(left)} more ${left === 1 ? 'file' : 'files'}` }]),
    { label: 'Yours', text: 'your own lines stay as they are' },
    { label: 'Undo', text: 'one command takes it out again' },
    ...(git === undefined ? [] : [{ label: 'Git', text: git }]),
  ];
}

/** What a plan says besides its files. */
export interface PlanWords {
  /** Whether a screen with the command and the folder came just before, so that the plan needs no mark of its own. */
  readonly isNamed: boolean;
  /** What a person should know of git, where there is no question about it. */
  readonly git?: string | undefined;
}

/** The plan: how many files, what happens to them in a few rows, and that it can be undone. */
export function planPage(
  theme: Theme,
  summaries: readonly PathSummary[],
  { isNamed, git }: PlanWords,
  brand: Brand,
): string[][] {
  const files = filesOf(summaries);
  const title = planTitle(files);
  return [
    isNamed
      ? fold(theme, toned('strong', `${title.charAt(0).toUpperCase()}${title.slice(1)}`))
      : mark(theme, WORDS.setup, title, brand),
    rows(theme, planRows(theme, files, git)),
  ];
}

/** Every file of a plan, one to a row, with the same labels as the short plan. */
export function everyFile(theme: Theme, summaries: readonly PathSummary[], more: readonly Row[]): string[] {
  const files = filesOf(summaries);
  const whole = (paths: readonly PathSummary[], row: Omit<Row, 'text'>): Row[] =>
    paths.map(({ path }) => ({ ...row, text: path }));
  const skipped = summaries.filter(({ group }) => group === 'skip');
  return rows(theme, [
    ...whole(files.created, { label: 'New', role: 'done' }),
    ...whole(files.removed, { label: 'Gone', role: 'danger' }),
    ...whole(files.extended, { label: 'Changed', role: 'look' }),
    ...whole(files.beside, { label: 'Kept', role: 'look' }),
    ...whole(skipped, { label: 'As it is' }),
    ...more,
  ]);
}

/** What the last picture of the writing says: how many files are in place, and how many wait for a decision. */
export interface Written {
  /** The name of the project's folder. */
  readonly folder: string;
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
  const backup = replaced === 0 ? '' : `a backup of ${countOf(replaced)} of yours`;
  const now = label === '' && done === 0 ? backup : label;
  return [
    ...fold(theme, `Writing  ${String(done)} of ${countOf(files)}`),
    ...fold(theme, toned('quiet', shortened(theme, now, LONGEST_FILE))),
  ];
}

function readyLines(theme: Theme, { folder, files, waiting }: Written): string[] {
  const project = folder === '' ? 'Your project' : shortened(theme, folder, LONGEST_FOLDER);
  const { role, text } = badge(theme, 'done', `${project} is ready.`);
  const wait = waiting === 1 ? '1 file waits' : `${String(waiting)} files wait`;
  return [
    ...fold(theme, [toned(role, text), ` ${countOf(files)} in place.`]),
    ...(waiting === 0 ? [] : fold(theme, toned('look', `${wait} for your decision, see below`))),
  ];
}
