import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { pluginRepository } from '../core/skill-delivery.js';
import { counted } from '../core/text.js';
import { mark } from './look/banner.js';
import { rows, table, withCommand } from './look/blocks.js';
import { fold, page, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { PART_LINES } from './part-lines.js';
import { shortFolder } from './screen.js';
import { STOP_CHECK } from './stop-option.js';

const BASE = 'base';
const NO_TESTS = 'has no test command yet, so nothing runs';
const STATE_COLUMNS = 3;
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
  return page(
    mark(theme, 'parts', shortFolder(theme, facts.folder), brand),
    group(theme, 'On', on, facts.verbose),
    facts.stopWaits === undefined ? [] : setTests(theme, facts.stopWaits.helps, brand),
    group(theme, 'Off', off, facts.verbose),
    facts.isSetUp ? howToTurn(theme, on, off) : notSetUp(theme),
  );
}

// A project has no copy of our pages, so the address stands there in full.
function setTests(theme: Theme, helps: boolean, brand: Brand): string[] {
  if (!helps) {
    const address = `https://github.com/${pluginRepository(brand)}/blob/main/docs/format-and-tests.md`;
    return withCommand(theme, 'To set a test command, see:', address);
  }
  return withCommand(theme, 'To set the test command, run:', npxLine('parts', 'on', STOP_CHECK));
}

function group(theme: Theme, title: string, parts: readonly ListedPart[], verbose: boolean): string[] {
  if (parts.length === 0) return [];
  const lines = parts.map(({ id, on, line = PART_LINES[id], description, reason }) => {
    const leftOut = verbose && reason !== undefined ? `. Left out: ${reason}.` : '';
    const state = on ? toned('done', 'on') : toned('quiet', 'off');
    return { state, id, about: (line ?? description) + leftOut };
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
  const heading = toned('strong', `${title}: ${counted(parts.length, 'part')}`);
  return [...fold(theme, heading), ...(theme.width < ROOMY ? narrow() : wide)];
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
  return withCommand(theme, 'Not set up here yet. Run:', npxLine('setup'));
}
