import type { Brand } from '../core/brand.js';
import { ArchkeeperError } from '../core/errors.js';
import { escapeUnprintable } from '../core/text.js';
import { COMMANDS } from './commands.js';
import type { Session } from './context.js';
import { mark } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { fold, page, toned } from './look/lines.js';
import { type Theme, themeFor } from './look/theme.js';
import { printError } from './output.js';
import { screenFor } from './screen.js';
import { reasonOf } from './thrown.js';

const TRY = '\nTry: ';
/** A hint that is one command of the kit, which then stands on a line of its own. */
const ONLY_COMMAND = /^run (npx [\w.@-]+(?: [\w<>=./-]+)*)$/;

/** An error as a screen: what stopped, and the way out. */
export function errorPage(theme: Theme, error: unknown, command: string, brand: Brand): string {
  const { stopped, details, command: wayOut } = wordsOf(error);
  return page(mark(theme, command, '', brand), fold(theme, badge(theme, 'danger', `Stopped. ${stopped}`)), [
    ...rows(theme, details),
    ...(wayOut === undefined ? [] : [...fold(theme, 'Run:'), ...fold(theme, toned('command', wayOut))]),
  ]);
}

interface ErrorWords {
  readonly stopped: string;
  readonly details: readonly Row[];
  readonly command?: string;
}

const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

function wordsOf(error: unknown): ErrorWords {
  if (!(error instanceof ArchkeeperError)) {
    return {
      stopped: 'Something went wrong that we did not expect.',
      details: [
        { label: 'Why', text: reasonOf(error) },
        { label: 'Way out', text: 'Run it again with --debug and send us what it says.' },
      ],
    };
  }
  const stopped = sentence(reasonIn(error));
  const command = ONLY_COMMAND.exec(error.hint)?.[1];
  if (command !== undefined) return { stopped, details: [], command };
  const hint = `${error.hint.charAt(0).toUpperCase()}${error.hint.slice(1)}`;
  return { stopped, details: [{ label: 'Way out', text: sentence(hint) }] };
}

// A problem is worded as what the file does or is, so the file's name makes it a sentence.
function reasonIn({ message, file, location }: ArchkeeperError): string {
  const split = message.indexOf(TRY);
  const problem = split === -1 ? message : message.slice(0, split);
  const lead = `${file}: `;
  return location === '' && problem.startsWith(lead) ? `${file} ${problem.slice(lead.length)}` : problem;
}

function commandIn(args: readonly string[]): string {
  const named = args.flatMap(
    (arg) => COMMANDS.find(({ name, was = [] }) => arg === name || was.includes(arg)) ?? [],
  );
  return named[0]?.name ?? '';
}

/** Prints an error on stderr: as a screen where a person reads stderr, else as the two lines a script gets. */
export function printFailure(session: Session, args: readonly string[], error: unknown): void {
  const { output, errors, brand } = session.context;
  const debug = session.flags().debug === true;
  if (errors?.isScreen !== true || screenFor(session) === undefined) {
    printError(output, error, debug);
    return;
  }
  output.stderr(errorPage(themeFor(errors), error, commandIn(args), brand));
  if (debug && error instanceof Error && error.stack !== undefined) {
    output.stderr(`${error.stack.split('\n').map(escapeUnprintable).join('\n')}\n`);
  }
}
