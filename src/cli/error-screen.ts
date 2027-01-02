import type { Brand } from '../core/brand.js';
import { ArchkeeperError, UsageError } from '../core/errors.js';
import { pluginRepository } from '../core/skill-delivery.js';
import { escapeUnprintable } from '../core/text.js';
import { commandLines, sentence } from './command-lines.js';
import { COMMANDS } from './commands.js';
import type { Session } from './context.js';
import { mark } from './look/banner.js';
import { badge, rows } from './look/blocks.js';
import { fold, page, toned } from './look/lines.js';
import { type Theme, themeFor } from './look/theme.js';
import { printError } from './output.js';
import { screenFor } from './screen.js';
import { reasonOf } from './thrown.js';

const TRY = '\nTry: ';
const LINE = /^line (\d+)/;

/** An error as a screen: what stopped, where, the way out, and that nothing was written where that is sure. */
export function errorPage(theme: Theme, error: unknown, command: string, brand: Brand): string {
  const head = mark(theme, command, '', brand);
  const stopped = (why: string): string[] => fold(theme, badge(theme, 'danger', `Stopped. ${why}`));
  if (!(error instanceof ArchkeeperError)) {
    return page(
      head,
      stopped('Something went wrong that we did not expect.'),
      rows(theme, [{ label: 'Why', text: reasonOf(error) }]),
      [
        ...fold(theme, 'Run it again with --debug, and open an issue with what it says:'),
        ...fold(theme, toned('command', `https://github.com/${pluginRepository(brand)}/issues`)),
      ],
    );
  }
  const [, line] = LINE.exec(error.location) ?? [];
  return page(
    head,
    stopped(sentence(reasonIn(error))),
    line === undefined ? [] : rows(theme, [{ label: 'Where', text: `${error.file}:${line}` }]),
    commandLines(theme, error.hint),
    // A command refuses what it was given before it writes anything.
    error instanceof UsageError ? fold(theme, 'Nothing was written.') : [],
  );
}

// A problem is mostly worded as what the file does or is, so the file's name makes it a sentence.
function reasonIn({ message, file, location }: ArchkeeperError): string {
  const split = message.indexOf(TRY);
  const whole = split === -1 ? message : message.slice(0, split);
  const lead = `${file}: ${LINE.test(location) ? `${location}: ` : ''}`;
  if (!whole.startsWith(lead) || (location !== '' && !LINE.test(location))) return whole;
  const problem = whole.slice(lead.length);
  return `${file}${location === '' || /^(?:is|has|holds) /.test(problem) ? '' : ':'} ${problem}`;
}

// The word of today for the command as it was typed.
function nameOf(typed: string | undefined): string {
  if (typed === undefined) return '';
  return COMMANDS.find(({ name, was = [] }) => typed === name || was.includes(typed))?.name ?? '';
}

/** Prints an error on stderr: as a screen where a person reads stderr, else as the two lines a script gets. */
export function printFailure(session: Session, command: string | undefined, error: unknown): void {
  const { output, errors, brand } = session.context;
  const debug = session.flags().debug === true;
  if (errors?.isScreen !== true || screenFor(session) === undefined) {
    printError(output, error, debug);
    return;
  }
  output.stderr(errorPage(themeFor(errors), error, nameOf(command), brand));
  if (debug && error instanceof Error && error.stack !== undefined) {
    output.stderr(`${error.stack.split('\n').map(escapeUnprintable).join('\n')}\n`);
  }
}
