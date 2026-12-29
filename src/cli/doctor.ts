import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { auditFindings } from '../core/doctor/audit/audit-checks.js';
import { doctorExitCode } from '../core/doctor/finding.js';
import { shown } from '../core/doctor/fix-text.js';
import { memoryFindings } from '../core/doctor/memory-checks.js';
import { UsageError } from '../core/errors.js';
import { lockFilePath } from '../core/lock.js';
import { IMPORT_GRAMMAR_VERSION } from '../core/memory-imports.js';
import type { CommandReport } from '../core/report-schema.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { escapeUnprintable, quoted } from '../core/text.js';
import { repositoryRoot } from '../hooks/runtime/git.js';
import type { CommandSetup, Session } from './context.js';
import { isSystemError } from './doctor-failure.js';
import { doctorInstall, type InstallReport } from './doctor-install.js';
import { findingReport, reportedFindings } from './doctor-report.js';
import { doctorView, isInUserFolder } from './doctor-view.js';
import { reporterFor } from './init-report.js';
import { jsonLine } from './output.js';
import { lstatOrUndefined } from './project-files.js';
import { projectRoot } from './project-root.js';
import { stateFolder } from './update-legacy.js';

const EXIT_HELP = `
In a project that was never set up, doctor audits the memory files Claude Code loads there: CLAUDE.md, AGENTS.md, the
rules and what they import.

doctor changes nothing. It exits 0 when it finds no error, and 1 on an error it finds, on a warning with --strict, or
when it cannot run, as where an install lost its config and its lock. With --json it prints one line, and none when it
cannot run, whose message goes to stderr.`;

interface DoctorFlags {
  readonly strict?: boolean;
}

/** State behind a link, or in a folder no one may read, counts as there: the install checks say what is wrong. */
function hasState(brand: Brand, rootReal: string): boolean {
  try {
    const { reading } = stateFolder(rootReal, brand);
    const files = [configPath(reading), lockFilePath(reading)];
    return files.some((file) => lstatOrUndefined(path.join(rootReal, file)) !== undefined);
  } catch (error) {
    if (isSystemError(error)) return true;
    throw error;
  }
}

/** The nearest folder above that is set up, looked for up to the root of the project's repository. */
function setUpAbove(brand: Brand, folder: string): string | undefined {
  const root = repositoryRoot(folder);
  if (root === undefined || root === folder) return undefined;
  const above = path.dirname(folder);
  return hasState(brand, above) ? above : setUpAbove(brand, above);
}

/** Whether a project was set up once, so that one that lost its config and its lock never passes for a plain one. */
function hasTraces({ stateDir, hookDir }: Brand, rootReal: string): boolean {
  return [stateDir, hookDir].some((folder) => {
    try {
      return lstatOrUndefined(path.join(rootReal, folder)) !== undefined;
    } catch (error) {
      if (isSystemError(error)) return true;
      throw error;
    }
  });
}

function refuseUserFolder(rootReal: string): never {
  throw new UsageError({
    file: quoted(rootReal),
    location: '',
    problem: 'is in your Claude Code user folder, whose files are your own and no project',
    hint: 'pass --cwd an existing project folder, or run doctor inside one',
  });
}

/** Whether doctor checks an install, or audits a project that never had one; it refuses what is neither. */
function modeFor({ context: { brand, home } }: Session, rootReal: string): 'install' | 'audit' {
  if (hasState(brand, rootReal)) return 'install';
  const above = setUpAbove(brand, rootReal);
  if (above === undefined && !hasTraces(brand, rootReal)) {
    if (isInUserFolder(rootReal, home)) refuseUserFolder(rootReal);
    return 'audit';
  }
  const init = `run npx ${brand.npmName} init to set the project up, or restore ${brand.stateDir}/ from git`;
  throw new UsageError({
    file: configPath(brand),
    location: '',
    problem: 'is missing, and so is the lock, so there is no install to check',
    hint: above === undefined ? init : `run doctor in ${path.relative(rootReal, above)}, which is set up`,
  });
}

function audited(home: string, rootReal: string): InstallReport {
  const today = new Date().toISOString().slice(0, 10);
  return { findings: auditFindings(doctorView(rootReal, home), rootReal, today), lock: undefined };
}

function installChecked(session: Session, root: string, rootReal: string): InstallReport {
  const { context } = session;
  const view = doctorView(rootReal, context.home);
  const programs = context.programsFor(rootReal);
  const { findings, lock } = doctorInstall(session, { root, rootReal, view, programs });
  return { findings: [...findings, ...memoryFindings(view, lock)], lock };
}

function runDoctor(session: Session, strict: boolean): number {
  const { context, info } = session;
  const globals = session.flags();
  const json = globals.json === true;
  const { say, paint } = reporterFor(context.output, json);
  const [root, rootReal] = projectRoot(context, globals.cwd, 'doctor');
  const mode = modeFor(session, rootReal);
  const { findings: found, lock } =
    mode === 'audit' ? audited(context.home, rootReal) : installChecked(session, root, rootReal);
  const findings = reportedFindings(found);
  const report: CommandReport = {
    reportVersion: REPORT_VERSION,
    command: 'doctor',
    root,
    strict,
    kit: { lock: lock === undefined ? null : shown(lock.kit.version), running: info.version },
    grammar: IMPORT_GRAMMAR_VERSION,
    findings,
    exitCode: doctorExitCode(findings, strict),
  };
  say(paint('bold', `${context.brand.displayName} doctor in ${escapeUnprintable(root)}`));
  if (mode === 'audit') say('No install here, so doctor checks only the memory files. Nothing is changed.');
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
