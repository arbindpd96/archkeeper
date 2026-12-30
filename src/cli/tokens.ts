import type { CommandSetup, Session } from './context.js';
import { reporterFor } from './init-report.js';
import { projectRoot } from './project-root.js';
import {
  checkedTokens,
  finished,
  hasError,
  problemLines,
  projectTokens,
  refuseFile,
  sayCount,
  TOKENS_FILE,
} from './tokens-file.js';
import { type ImportFlags, runImport } from './tokens-import.js';

function runValidate(session: Session): number {
  const { context, flags } = session;
  const [root, rootReal] = projectRoot(context, flags().cwd, 'tokens validate');
  const text = projectTokens(rootReal);
  if (text === undefined) {
    const hint = `write it, or run ${context.brand.binName} tokens import <file> with an export of your design tool`;
    return refuseFile(TOKENS_FILE, 'is not there', hint);
  }
  const checked = checkedTokens(text);
  const report = reporterFor(context.output, flags().json === true);
  for (const line of problemLines(report, checked)) report.say(line);
  sayCount(report, checked);
  const exitCode = hasError(checked) ? 1 : 0;
  return finished(session, {
    command: 'tokens validate',
    root,
    changes: null,
    ...checked,
    applied: null,
    exitCode,
  });
}

/**
 * `tokens validate` checks the project's design tokens and writes nothing; `tokens import <file>` fills them from an
 * export of a design tool. Both are offline (ADR-0022).
 */
export const setupTokens: CommandSetup = (command, session) => {
  command
    .command('validate')
    .description(`Check ${TOKENS_FILE} and write nothing; exit 1 on an error`)
    .action(() => {
      session.finish(runValidate(session));
    });
  command
    .command('import')
    .description(`Add and change tokens in ${TOKENS_FILE}, and remove none; exit 2 when it needs a review`)
    .argument('<file>', "A design tool's export in the DTCG format, of one mode")
    .option('--dry-run', 'Print the plan and a diff, and write nothing')
    .addHelpText(
      'after',
      '\nA file with CRLF line ends gets them throughout, and a byte-order mark is dropped.',
    )
    .action(async (file: string, flags: ImportFlags) => {
      session.finish(await runImport(session, file, flags));
    });
};
