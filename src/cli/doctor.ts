import path from 'node:path';
import { configPath } from '../core/config.js';
import { doctorExitCode } from '../core/doctor/finding.js';
import { memoryFindings } from '../core/doctor/memory-checks.js';
import { UsageError } from '../core/errors.js';
import { lockFilePath } from '../core/lock.js';
import { IMPORT_GRAMMAR_VERSION } from '../core/memory-imports.js';
import type { CommandReport } from '../core/report-schema.js';
import { escapeUnprintable } from '../core/text.js';
import type { CommandSetup, Session } from './context.js';
import { doctorInstall } from './doctor-install.js';
import { findingReport, reportedFindings } from './doctor-report.js';
import { doctorView } from './doctor-view.js';
import { reporterFor } from './init-report.js';
import { jsonLine } from './output.js';
import { lstatOrUndefined } from './project-files.js';
import { projectRoot } from './project-root.js';
import { stateFolder } from './update-legacy.js';

const EXIT_HELP = `
doctor changes nothing. It exits 0 when it finds no error, and 1 on an error it finds, on a warning with --strict, or
when it cannot run, as in a project that was never set up. With --json it prints one line, and none when it cannot
run, whose message goes to stderr.`;

interface DoctorFlags {
  readonly strict?: boolean;
}

// State behind a link counts as there: the install checks refuse to read it and say so.
function refuseWithoutState({ context: { brand } }: Session, rootReal: string): void {
  const { reading } = stateFolder(rootReal, brand);
  const files = [configPath(reading), lockFilePath(reading)];
  if (files.some((file) => lstatOrUndefined(path.join(rootReal, file)) !== undefined)) return;
  throw new UsageError({
    file: configPath(brand),
    location: '',
    problem: 'is missing, and so is the lock, so there is no install to check',
    hint: `run ${brand.binName} init to set the project up, or restore ${brand.stateDir}/ from git`,
  });
}

function runDoctor(session: Session, strict: boolean): number {
  const { context, info } = session;
  const globals = session.flags();
  const json = globals.json === true;
  const { say, paint } = reporterFor(context.output, json);
  const [root, rootReal] = projectRoot(context, globals.cwd, 'doctor');
  refuseWithoutState(session, rootReal);
  const view = doctorView(rootReal, context.home);
  const programs = context.programsFor(rootReal);
  const { findings: installed, lock } = doctorInstall(session, { root, rootReal, view, programs });
  const findings = reportedFindings([...installed, ...memoryFindings(view, lock)]);
  const report: CommandReport = {
    command: 'doctor',
    root,
    strict,
    kit: { lock: lock?.kit.version ?? null, running: info.version },
    grammar: IMPORT_GRAMMAR_VERSION,
    findings,
    exitCode: doctorExitCode(findings, strict),
  };
  say(paint('bold', `${context.brand.displayName} doctor in ${escapeUnprintable(root)}`));
  say(`Imports are read as Claude Code ${IMPORT_GRAMMAR_VERSION} reads them.`);
  say();
  for (const line of findingReport(findings, paint)) say(line);
  if (json) context.output.stdout(jsonLine(report));
  return report.exitCode;
}

/**
 * `doctor` (#42, ADR-0018): checks the install and the memory files Claude Code loads, and prints each finding with
 * why it matters and one fix. It writes nothing, asks nothing and stays offline.
 */
export const setupDoctor: CommandSetup = (command, session) => {
  command
    .option('--strict', 'Exit 1 on a warning too, such as in CI')
    .addHelpText('after', EXIT_HELP)
    .action(({ strict = false }: DoctorFlags) => {
      session.finish(runDoctor(session, strict));
    });
};
