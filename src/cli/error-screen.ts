import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { ArchkeeperError, problemLine, UsageError } from '../core/errors.js';
import { pluginRepository } from '../core/skill-delivery.js';
import { escapeUnprintable } from '../core/text.js';
import { COMMANDS } from './commands.js';
import type { Session } from './context.js';
import { mark } from './look/banner.js';
import { badge, rows, withCommand } from './look/blocks.js';
import { fold, page } from './look/lines.js';
import { type Theme, themeFor } from './look/theme.js';
import { printError, styled } from './output.js';
import { capital, commandLines, screenFor, sentence } from './screen.js';
import { reasonOf } from './thrown.js';

const LINE = /^line (\d+)/;
const NOTHING_WRITTEN = 'Nothing was written.';

/** An error as a screen: what stopped, where, the way out, and that nothing was written where that is sure. */
export function errorPage(theme: Theme, error: unknown, command: string, brand: Brand): string {
  const head = mark(theme, command, '', brand);
  const stopped = (why: string): string[] => fold(theme, badge(theme, 'danger', `Stopped. ${why}`));
  if (!(error instanceof ArchkeeperError)) {
    return page(
      head,
      stopped('Something went wrong that we did not expect.'),
      rows(theme, [{ label: 'Why', text: reasonOf(error) }]),
      withCommand(
        theme,
        'Run it again with --debug, and open an issue with what it says:',
        `https://github.com/${pluginRepository(brand)}/issues`,
      ),
    );
  }
  const [, line] = LINE.exec(error.location) ?? [];
  return page(
    head,
    stopped(sentence(reasonIn(error))),
    line === undefined ? [] : rows(theme, [{ label: 'Where', text: `${error.file}:${line}` }]),
    commandLines(theme, { text: error.hint, run: error.run }),
    // A command refuses what it was given before it writes anything.
    error instanceof UsageError ? fold(theme, NOTHING_WRITTEN) : [],
  );
}

// A problem is mostly worded as what the file does or is, so the file's name makes it a sentence.
function reasonIn(error: ArchkeeperError): string {
  const { file, location, problem } = error;
  if (location !== '' && !LINE.test(location)) return problemLine(error);
  return `${file}${location === '' || /^(?:is|has|holds) /.test(problem) ? '' : ':'} ${problem}`;
}

// The word of today for the command as it was typed.
function nameOf(typed: string | undefined): string {
  if (typed === undefined) return '';
  return COMMANDS.find(({ name, was = [] }) => typed === name || was.includes(typed))?.name ?? '';
}

/** A wrong command line as a screen: what we do not know, the nearest word we do, and where all of them stand. */
export function mistypedPage(theme: Theme, message: string, command: string, brand: Brand): string {
  const [what = '', meant = ''] = message.replace(/^error: /, '').split('\n');
  const stopped = `Stopped. ${sentence(capital(what))} ${meant.slice(1, -1)}`.trimEnd();
  const help = [npxLine(), command, '--help'].filter((word) => word !== '').join(' ');
  return page(
    mark(theme, command, '', brand),
    fold(theme, badge(theme, 'danger', stopped)),
    withCommand(theme, `To see ${soughtIn(what)}, run:`, help),
    fold(theme, NOTHING_WRITTEN),
  );
}

// What the help has for somebody who typed this: the list of what they missed, or how the command is used.
function soughtIn(message: string): string {
  if (message.startsWith('unknown command ')) return 'all commands';
  return /^(?:unknown )?option /.test(message) ? 'all options' : 'how it is used';
}

/** Prints what {@link mistypedPage} says on stderr, or for a script the message and one line with the way to the help. */
export function printMistyped(session: Session, command: string | undefined, message: string): void {
  const { output, errors, brand } = session.context;
  const isScreen = errors?.isScreen === true && screenFor(session) !== undefined;
  output.stderr(
    isScreen
      ? mistypedPage(themeFor(errors), message, nameOf(command), brand)
      : `${styled(output, 'red', message, 'stderr')}\nTry: ${npxLine()} --help\n`,
  );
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
