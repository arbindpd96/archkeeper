import type { Brand } from '../core/brand.js';
import { npxLine, WORDS } from '../core/command-words.js';
import { type Row, rows } from './look/blocks.js';
import { columnsOf, fold, page, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';

type Line = readonly [typed: string, says: string];

const commandLines = ({ binName }: Brand): readonly Line[] => [
  [WORDS.setup, 'set up this project'],
  [WORDS.check, 'find what is wrong or out of date'],
  [WORDS.fix, 'go through the drafted fixes, one by one'],
  [WORDS.update, 'get a newer version, keep your changes'],
  [WORDS.parts, 'turn parts on or off'],
  [`${WORDS.scan} <folder>`, 'look into a downloaded project first'],
  [WORDS.remove, `take ${binName} out again`],
];

const SLASH_LINES: readonly Line[] = [
  ['/start', 'begin a feature'],
  ['/save', 'note where you stopped'],
  ['/decide', 'write down a decision'],
  ['/why', 'find out why it is so'],
];

const FLAG_LINES: readonly Line[] = [
  ['--dry-run', `${WORDS.setup}, ${WORDS.update}, ${WORDS.remove}: show it, change nothing`],
  ['--help', 'any command: say more about it'],
];

/** The help a person gets in a terminal: one screen, which names the line that prints everything. */
export function shortHelp(theme: Theme, brand: Brand): string {
  const commands = commandLines(brand);
  const labels = Math.max(...[...commands, ...SLASH_LINES, ...FLAG_LINES].map(([typed]) => columnsOf(typed)));
  const list = (lines: readonly Line[]): string[] =>
    rows(
      theme,
      lines.map(([label, text]): Row => ({ label, role: 'command', text })),
      labels,
    );
  const heading = (text: string): string[] => fold(theme, toned('strong', text));
  return page(
    fold(theme, ['Just type ', toned('command', npxLine()), '. It shows you the rest.']),
    list(commands),
    [...heading('Inside Claude Code'), ...list(SLASH_LINES)],
    [...heading('Good to know'), ...list(FLAG_LINES)],
    [...fold(theme, 'Everything else:'), ...fold(theme, toned('command', `${npxLine()} help all`))],
  );
}
