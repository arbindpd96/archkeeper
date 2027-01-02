import { realpathSync } from 'node:fs';
import path from 'node:path';
import { npxLine, WORDS } from '../core/command-words.js';
import { UsageError, type WayOut } from '../core/errors.js';
import { DOCS_DATE, inspectFolder } from '../core/inspect/inspect.js';
import { kitHooksOf } from '../core/inspect/kit-hooks.js';
import { folderSandbox } from '../core/inspect/settings-findings.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { quoted } from '../core/text.js';
import type { CliContext, CommandSetup, Session } from './context.js';
import { isInUserFolder } from './doctor-view.js';
import { reporterFor } from './reporter.js';
import { userSandbox } from './init-sandbox.js';
import { DATA_NOTICE, inspectLines, type InspectReport, NOT_LOOKED_AT } from './inspect-report.js';
import { inspectView } from './inspect-view.js';
import { packageRoot } from './kit.js';
import { jsonLine } from './output.js';
import { isAtOrBelow } from './project-files.js';
import { projectRoot } from './project-root.js';
import { scanPage } from './scan-screen.js';
import { screenFor } from './screen.js';

const HELP = `
Start it from outside the folder, since npx can run code of the folder it starts in:
  cd ~
  ${npxLine('scan', '<folder>')}

It runs, changes and sends nothing. It exits 0 only when it read everything it looks at in full and found nothing;
anything else, a note too, exits 1. No finding is no promise: the report ends with what was not looked at.`;

const WHICH_FOLDER: WayOut = {
  hint: `name the downloaded folder: ${npxLine('scan', '<folder>')}`,
  run: [npxLine('scan', '<folder>')],
};

function refuse(file: string, problem: string): never {
  throw new UsageError({ file, location: '', problem, ...WHICH_FOLDER });
}

function folderOf(session: Session, folder: string): [root: string, rootReal: string] {
  const { cwd, home } = session.context;
  if (session.flags().cwd !== undefined) refuse('--cwd', `cannot be used with ${WORDS.scan}`);
  if (folder === '') refuse('<folder>', 'is empty');
  const [root, rootReal] = projectRoot({ cwd, home }, folder, WORDS.scan, WHICH_FOLDER);
  if (isInUserFolder(rootReal, home)) refuse(quoted(root), 'is in your Claude Code user folder');
  return [root, rootReal];
}

// npx reads settings of the folder it starts in, and can run a program there that has the kit's name.
function isStartedInside({ cwd }: CliContext, rootReal: string): boolean {
  return [cwd, packageRoot()].some((folder) => isAtOrBelow(realpathSync.native(folder), rootReal));
}

function runInspect(session: Session, folder: string, verbose: boolean): number {
  const { context, info, catalog } = session;
  const [root, rootReal] = folderOf(session, folder);
  const view = inspectView(rootReal);
  const listing = inspectFolder(view, kitHooksOf(catalog.modules.values(), context.brand));
  const isClean = Object.values(listing.counts).every((count) => count === 0);
  const report: InspectReport = {
    reportVersion: REPORT_VERSION,
    command: 'inspect',
    root,
    kit: { running: info.version },
    docs: DOCS_DATE,
    startedInside: isStartedInside(context, rootReal),
    complete: listing.complete,
    sandbox: { user: userSandbox(context.home), folder: folderSandbox(view) },
    counts: listing.counts,
    findings: [...listing.findings],
    notChecked: [...listing.notChecked],
    leftOut: [...listing.leftOut],
    filesNotNamed: listing.filesNotNamed,
    notLookedAt: [...NOT_LOOKED_AT],
    dataNotice: DATA_NOTICE,
    exitCode: isClean ? 0 : 1,
  };
  const theme = screenFor(session);
  if (theme !== undefined) {
    const screen = { folder: path.basename(rootReal), verbose, brand: context.brand };
    context.output.stdout(scanPage(theme, report, screen));
    return report.exitCode;
  }
  const reporter = reporterFor(context, session.flags());
  for (const line of inspectLines(report, context.brand, reporter)) reporter.say(line);
  if (session.flags().json === true) context.output.stdout(jsonLine(report));
  return report.exitCode;
}

/**
 * `scan`: lists what the agent configuration of a folder nobody trusts yet would run, allow or send.
 * It starts, writes and contacts nothing (ADR-0020).
 */
export const setupInspect: CommandSetup = (command, session) => {
  command
    .argument('<folder>', 'The downloaded folder')
    .option('--verbose', 'List every finding with its reason and advice, as a script always gets them')
    .addHelpText('after', HELP)
    .action((folder: string, flags: { readonly verbose?: boolean }) => {
      session.finish(runInspect(session, folder, flags.verbose === true));
    });
};
