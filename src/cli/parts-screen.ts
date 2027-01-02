import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { pluginRepository } from '../core/skill-delivery.js';
import { mark } from './look/banner.js';
import { rows, table, withCommand } from './look/blocks.js';
import { fold, page, type Toned, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { PART_LINES } from './part-lines.js';
import { shortFolder } from './screen.js';
import { STOP_CHECK } from './stop-option.js';

const BASE = 'base';
const NO_TESTS = 'has no test command yet, so nothing runs';
/** How the short line of each part with rules for a language or a framework begins. */
const RULES_FOR = 'rules for ';
const STATE_COLUMNS = 3;
const EMPTY_ROW = ['', '', ''];
/** From this width on, what a part does stands beside its name, and below that under it. */
const ROOMY = 60;

/** One part as the list shows it. */
export interface ListedPart {
  readonly id: string;
  readonly on: boolean;
  /** What its manifest says, for a part without a short line. */
  readonly description: string;
  /** What to say in place of its short line. */
  readonly line?: string;
  /** Why it is off although the config or the size asks for it. */
  readonly reason?: string | undefined;
}

/** What the list of parts says. */
export interface PartsFacts {
  readonly folder: string;
  readonly isSetUp: boolean;
  readonly parts: readonly ListedPart[];
  /** Whether to say why a part is left out. */
  readonly verbose: boolean;
  /** A stop check that is on without a test command, and whether turning it on again asks for one. */
  readonly stopWaits?: { readonly helps: boolean } | undefined;
}

/** The parts that are on, those that are off, and how to turn one on or off. */
export function partsPage(theme: Theme, facts: PartsFacts, brand: Brand): string {
  const waits = (id: string): boolean => id === STOP_CHECK && facts.stopWaits !== undefined;
  const on = facts.parts
    .filter((part) => part.on)
    .map((part) => (waits(part.id) ? { ...part, line: NO_TESTS } : part));
  const off = facts.parts.filter((part) => !part.on);
  const shown = facts.verbose ? off : withRulesInOne(off);
  const hint = shown.length < off.length ? ' (--verbose names every part)' : '';
  const [onRows, offRows] = groups(theme, on, shown, facts.verbose);
  return page(
    mark(theme, 'parts', shortFolder(theme, facts.folder), brand),
    onRows,
    facts.stopWaits === undefined ? [] : setTests(theme, facts.stopWaits.helps, brand),
    offRows,
    facts.isSetUp ? howToTurn(theme, on, off, hint) : notSetUp(theme, hint),
  );
}

// Most projects need none of the rules that are off, so together they take one row: the list then fits 24 rows.
function withRulesInOne(off: readonly ListedPart[]): readonly ListedPart[] {
  const names = new Map(
    off.flatMap(({ id }) => {
      const line = PART_LINES[id] ?? '';
      return line.startsWith(RULES_FOR) ? [[id, line.slice(RULES_FOR.length)] as const] : [];
    }),
  );
  if (names.size < 2) return off;
  const row = { id: 'other rules', on: false, description: '', line: [...names.values()].join(', ') };
  return [...off.filter(({ id }) => !names.has(id)), row];
}

// A project has no copy of our pages, so the address stands there in full.
function setTests(theme: Theme, helps: boolean, brand: Brand): string[] {
  if (!helps) {
    const address = `https://github.com/${pluginRepository(brand)}/blob/main/docs/format-and-tests.md`;
    return withCommand(theme, 'To set a test command, see:', address);
  }
  return fold(theme, ['To set the test command: ', toned('command', npxLine('parts', 'on', STOP_CHECK))]);
}

type Cells = readonly [state: Toned, id: string, about: string];

function cellsOf(
  { id, on, line = PART_LINES[id], description, reason }: ListedPart,
  verbose: boolean,
): Cells {
  const leftOut = verbose && reason !== undefined ? `. Left out: ${reason}.` : '';
  return [on ? toned('done', 'on') : toned('quiet', 'off'), id, (line ?? description) + leftOut];
}

function narrow(theme: Theme, lines: readonly Cells[]): string[] {
  return lines.flatMap(([state, id, about]) => [
    ...rows(theme, [{ label: state.text, role: state.role, text: id }], STATE_COLUMNS),
    ...rows(theme, [{ label: '', text: toned('quiet', about) }], STATE_COLUMNS),
  ]);
}

// Both groups come from one table, so that their columns stand below each other.
function groups(
  theme: Theme,
  on: readonly ListedPart[],
  off: readonly ListedPart[],
  verbose: boolean,
): [on: string[], off: string[]] {
  const onCells = on.map((part) => cellsOf(part, verbose));
  const offCells = off.map((part) => cellsOf(part, verbose));
  if (theme.width < ROOMY) return [narrow(theme, onCells), narrow(theme, offCells)];
  const [, ...lines] = table(theme, EMPTY_ROW, [...onCells, EMPTY_ROW, ...offCells]);
  const between = lines.indexOf('');
  return [lines.slice(0, between), lines.slice(between + 1)];
}

// The commands name a real part each, so that a copied line works as it stands.
function howToTurn(
  theme: Theme,
  on: readonly ListedPart[],
  off: readonly ListedPart[],
  hint: string,
): string[] {
  const [first] = off;
  const last = on.find(({ id }) => id !== BASE);
  const ways = [...(first === undefined ? [] : ['on']), ...(last === undefined ? [] : ['off'])];
  return [
    ...fold(theme, `Turn one ${ways.join(' or ')} with${hint}:`),
    ...(first === undefined ? [] : fold(theme, toned('command', npxLine('parts', 'on', first.id)))),
    ...(last === undefined ? [] : fold(theme, toned('command', npxLine('parts', 'off', last.id)))),
  ];
}

function notSetUp(theme: Theme, hint: string): string[] {
  return withCommand(theme, `Not set up here yet${hint}. Run:`, npxLine('setup'));
}
