import type { Brand } from '../core/brand.js';
import { npxLine, WORDS } from '../core/command-words.js';
import { type Fate, fateOf, type PathSummary, type PlanRow, rowsByFolder } from '../core/plan-summary.js';
import { counted } from '../core/text.js';
import { BUILT, gate, mark, UNBUILT } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { columnsOf, fold, shortened, toned } from './look/lines.js';
import type { Scene } from './look/motion.js';
import type { Theme } from './look/theme.js';
import { countOf, recordRow, YOURS } from './plan-rows.js';
import { backupLine, shortFolder, wholeCommands } from './screen.js';

const LONGEST_FILE = 48;
/**
 * All rows of the plan but the last ones, which say what stays and how to undo it. Where they are too many, the kit's
 * own new files are left out, never one of the user's.
 */
const MOST_ROWS = 8;
const OWN_RECORDS = 'Only our own records change';
/** Where an answer with its number of tokens no longer fits on one line. */
const ROOMY = 72;

/** Whether the answers about the size have room for their tokens. */
export function showsTokens(theme: Theme): boolean {
  return theme.width >= ROOMY;
}

/** What stands above the question about the size: the gate with the folder setup writes to, and that parts can go. */
export function sizeGate(theme: Theme, folder: string, brand: Brand): string[] {
  const inside = (room: Theme): string[] => [
    ...fold(room, 'Medium suits most projects. You can change it later.'),
    ...(showsTokens(theme) ? fold(room, 'Read by Claude at every start. Long notes add more.') : []),
  ];
  const where = folder === '' ? '' : ` in ${shortFolder(theme, folder)}`;
  const above = gate(theme, { title: `${WORDS.setup}${where}`, inside }, UNBUILT, brand);
  return [...above, '', ...fold(theme, 'You can turn single parts off later too.')];
}

/** What a plan does to the project's files, each path in one list. */
interface PlanFiles {
  readonly created: readonly PathSummary[];
  readonly extended: readonly PathSummary[];
  /** Files of the user's that stay, with the kit's version beside each. */
  readonly beside: readonly PathSummary[];
  readonly removed: readonly PathSummary[];
}

function filesOf(summaries: readonly PathSummary[]): PlanFiles {
  const files = (...fates: readonly Fate[]): PathSummary[] =>
    summaries.filter((summary) => fates.includes(fateOf(summary)));
  return {
    created: files('new'),
    extended: files('changed', 'both'),
    beside: files('beside', 'conflict'),
    removed: files('gone'),
  };
}

function planTitle({ created, extended, beside, removed }: PlanFiles): string {
  const fresh = created.length + beside.length;
  const lines = `${String(extended.length)} of yours ${extended.length === 1 ? 'gets' : 'get'} lines`;
  const news = countOf(fresh, 'new ');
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
  const parts = [...(holds('/guard-') ? ['guards'] : []), ...(holds('/skills/') ? ['commands'] : [])];
  return row.folder === '.claude' && parts.length > 0 ? `: ${parts.join(' and ')}` : '';
}

const NEW = { label: 'New', role: 'done' } as const;

function newRow(theme: Theme, row: PlanRow, created: readonly PathSummary[]): Counted {
  const name = (file: string, others = 0): string => shortened(theme, file, LONGEST_FILE - others);
  const purpose = purposeOf(row, created);
  if (row.kind === 'folder') {
    const start = `${countOf(row.count)} in `;
    const text = `${start}${name(`${row.folder}/`, columnsOf(start))}${purpose}`;
    return { ...NEW, files: row.count, text };
  }
  if (row.kind === 'path') return { ...NEW, files: 1, text: name(row.summary.path) };
  const isNote = (file: string): boolean => NOTES.includes(file);
  const ordered = [...row.names.filter(isNote), ...row.names.filter((file) => !isNote(file))];
  const first = ordered.slice(0, Math.max(1, ordered.filter(isNote).length));
  const others = ordered.length - first.length;
  const more = others === 0 ? '' : ` and ${String(others)} more`;
  const text = `${name(first.join(', '), columnsOf(more))}${more}${purpose}`;
  return { ...NEW, files: ordered.length, text };
}

const countOfYours = ({ removed, extended, beside }: PlanFiles): number =>
  removed.length + extended.length + beside.length;

// A row for each file of the user's, or, where those are too many, one for each thing that happens, with all names.
function rowsOfYours(theme: Theme, files: PlanFiles): Row[] {
  const { removed, extended, beside } = files;
  const isLong = countOfYours(files) > MOST_ROWS - 2;
  const named = (files: readonly PathSummary[], row: Omit<Row, 'text'>, after = ''): Row[] => {
    const names = files.map(({ path }) => shortened(theme, path, LONGEST_FILE));
    const texts = isLong && names.length > 0 ? [names.join(', ')] : names;
    return texts.map((text) => ({ ...row, text: text + after }));
  };
  const isOne = !isLong || beside.length === 1;
  return [
    ...named(removed, { label: 'Gone', role: 'danger' }),
    ...named(extended, { label: 'Changed', role: 'look' }, ': our lines come in, yours stay'),
    ...named(
      beside,
      { label: 'Kept', role: 'look' },
      isOne ? ': yours stays, ours is next to it' : ': yours stay, ours are next to them',
    ),
  ];
}

function planRows(theme: Theme, files: PlanFiles, words: PlanWords): Row[] {
  const { found, records, ownRules, hooks, strict = [], git } = words;
  const fresh = rowsByFolder('create', files.created).map((row) => newRow(theme, row, files.created));
  const yours = rowsOfYours(theme, files);
  const touched = countOfYours(files);
  const fits = fresh.length + touched <= MOST_ROWS;
  const shown = fits ? fresh : fresh.slice(0, Math.max(1, MOST_ROWS - 1 - touched));
  const left = fresh.slice(shown.length).reduce((sum, row) => sum + row.files, 0);
  return [
    { label: 'For', text: found },
    ...shown,
    ...(left === 0 ? [] : [{ label: '', text: `and ${countOf(left, 'more new ')}` }]),
    ...yours,
    ...(records === undefined ? [] : [recordRow(records)]),
    YOURS,
    ...(ownRules === undefined ? [] : [{ label: 'Rules', role: 'look' as const, text: ownRules }]),
    ...(hooks === undefined ? [] : [{ label: 'Hooks', role: 'look' as const, text: hooks }]),
    ...strict,
    { label: 'Undo', text: wholeCommands(`${npxLine('remove')} takes it out again`) },
    ...(git === undefined ? [] : [{ label: 'Git', text: git }]),
  ];
}

/** What a plan says besides its files. */
export interface PlanWords {
  /** Whether a screen with the command and the folder came just before, so that the plan needs no mark of its own. */
  readonly isNamed: boolean;
  /** What setup found and what it sets up for it, with the parts it leaves out. */
  readonly found: string;
  /** The folder of the kit's own records, where the plan writes any. */
  readonly records: string | undefined;
  /** What Claude reads at every start already, where the project's own rules are long. */
  readonly ownRules?: string | undefined;
  /** What happens beside hooks of the person's own, where both are on the same events. */
  readonly hooks?: string | undefined;
  /** What the strict preset asks of everyone in the project, where this run turns it on. */
  readonly strict?: readonly Row[];
  /** What a person should know of git, where there is no question about it. */
  readonly git?: string | undefined;
}

/** The plan: how many files, what happens to them in a few rows, and that it can be undone. */
export function planPage(
  theme: Theme,
  summaries: readonly PathSummary[],
  words: PlanWords,
  brand: Brand,
): string[][] {
  const files = filesOf(summaries);
  const title = planTitle(files);
  return [
    words.isNamed ? fold(theme, toned('strong', title)) : mark(theme, WORDS.setup, title, brand),
    rows(theme, planRows(theme, files, words)),
  ];
}

/** What the last picture of the writing says: how many files are in place, and how many wait for a decision. */
export interface Written {
  /** The name of the project's folder. */
  readonly folder: string;
  readonly files: number;
  /** How many of them were there before, each of which gets a backup. */
  readonly replaced: number;
  readonly waiting: number;
  /** Where the files are as they were before, once setup has changed any. */
  readonly backup?: string | undefined;
}

/** The gate while setup writes, and once everything is in place, then with the backup right below it. */
export function writingGate(theme: Theme, scene: Scene, written: Written, brand: Brand): string[] {
  const isBuilt = scene.building === BUILT;
  const inside = (room: Theme): string[] =>
    isBuilt ? readyLines(room, written) : writingLines(room, scene, written);
  const above = gate(theme, { title: WORDS.setup, inside }, scene.building, brand);
  return isBuilt ? [...above, ...backupLine(theme, written.backup)] : above;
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
  const project = folder === '' ? 'Your project' : shortFolder(theme, folder);
  const { role, text } = badge(theme, 'done', `${project} is ready.`);
  const wait = counted(waiting, 'file waits', 'files wait');
  const wrote = files === 0 ? 'Only our own records changed.' : `${countOf(files)} in place.`;
  return [
    ...fold(theme, [toned(role, text), ` ${wrote}`]),
    ...(waiting === 0 ? [] : fold(theme, badge(theme, 'look', `${wait} for your decision.`))),
  ];
}
