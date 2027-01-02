import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { mark } from './look/banner.js';
import { rows, table } from './look/blocks.js';
import { fold, page, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { PART_LINES } from './part-lines.js';
import { shortFolder } from './screen.js';

const BASE = 'base';
const STATE_COLUMNS = 3;
/** From this width on, what a part does stands beside its name, and below that under it. */
const ROOMY = 60;

/** One part as the list shows it. */
export interface ListedPart {
  readonly id: string;
  readonly on: boolean;
  /** What its manifest says, for a part without a short line. */
  readonly description: string;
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
}

/** The parts that are on, those that are off, and how to turn one on or off. */
export function partsPage(theme: Theme, facts: PartsFacts, brand: Brand): string {
  const on = facts.parts.filter((part) => part.on);
  const off = facts.parts.filter((part) => !part.on);
  return page(
    mark(theme, 'parts', shortFolder(theme, facts.folder), brand),
    group(theme, 'On', on, facts.verbose),
    group(theme, 'Off', off, facts.verbose),
    facts.isSetUp ? howToTurn(theme, on, off) : notSetUp(theme),
  );
}

function group(theme: Theme, title: string, parts: readonly ListedPart[], verbose: boolean): string[] {
  if (parts.length === 0) return [];
  const lines = parts.map(({ id, on, description, reason }) => {
    const leftOut = verbose && reason !== undefined ? `. Left out: ${reason}.` : '';
    const state = on ? toned('done', 'on') : toned('quiet', 'off');
    return { state, id, about: (PART_LINES[id] ?? description) + leftOut };
  });
  const [, ...wide] = table(
    theme,
    ['', '', ''],
    lines.map(({ state, id, about }) => [state, id, about]),
  );
  const narrow = (): string[] =>
    lines.flatMap(({ state, id, about }) => [
      ...rows(theme, [{ label: state.text, role: state.role, text: id }], STATE_COLUMNS),
      ...rows(theme, [{ label: '', text: toned('quiet', about) }], STATE_COLUMNS),
    ]);
  const count = `${String(parts.length)} ${parts.length === 1 ? 'part' : 'parts'}`;
  return [...fold(theme, toned('strong', `${title}: ${count}`)), ...(theme.width < ROOMY ? narrow() : wide)];
}

// The commands name a real part each, so that a copied line works as it stands.
function howToTurn(theme: Theme, on: readonly ListedPart[], off: readonly ListedPart[]): string[] {
  const [first] = off;
  const last = on.find(({ id }) => id !== BASE);
  return [
    ...fold(theme, 'Turn one on or off with:'),
    ...(first === undefined ? [] : fold(theme, toned('command', npxLine('parts', 'on', first.id)))),
    ...(last === undefined ? [] : fold(theme, toned('command', npxLine('parts', 'off', last.id)))),
  ];
}

function notSetUp(theme: Theme): string[] {
  return [...fold(theme, 'Not set up here yet. Run:'), ...fold(theme, toned('command', npxLine()))];
}
