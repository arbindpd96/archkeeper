import type { Stats } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { npxLine, WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { auditFindings } from '../core/doctor/audit/audit-checks.js';
import { doctorExitCode } from '../core/doctor/finding.js';
import { shown } from '../core/doctor/fix-text.js';
import { memoryScore, type MemoryScore, SCORE_VERSION, scoreBadge } from '../core/doctor/score.js';
import { type MemoryReport, memoryReport } from '../core/doctor/shared-memory.js';
import { UsageError, type WayOut } from '../core/errors.js';
import { DRAFTING_MODULE, takesDraft } from '../core/fix/by-hand.js';
import { lockFilePath } from '../core/lock.js';
import { IMPORT_GRAMMAR_VERSION } from '../core/memory-imports.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { SLASH } from '../core/slash-names.js';
import { quoted } from '../core/text.js';
import { skillCommand } from '../hooks/runtime/skill-command.js';
import { repositoryRoot } from '../system/git.js';
import { baseFolder } from './blob-store.js';
import { liveFindings } from './check-live.js';
import { type CheckFacts, checkPage } from './check-screen.js';
import type { CommandSetup, Session } from './context.js';
import { isSystemError } from './doctor-failure.js';
import { doctorInstall, type InstallReport } from './doctor-install.js';
import {
  doctorLines,
  type DoctorReport,
  hasUncounted,
  reportedFindings,
  scoreText,
  whyNoScore,
} from './doctor-report.js';
import { doctorView, isInUserFolder } from './doctor-view.js';
import { reporterFor } from './reporter.js';
import { jsonLine } from './output.js';
import { lstatOrUndefined } from './project-files.js';
import { projectRoot } from './project-root.js';
import { tell } from './screen.js';

const EXIT_HELP = `
In a project that was never set up, ${WORDS.check} audits the memory files Claude Code loads there: CLAUDE.md, AGENTS.md, the
rules and what they import.

${WORDS.check} changes nothing. It exits 0 when it finds no error, and 1 on an error it finds, on a warning with --strict, or
when it cannot run, as where an install lost its config and its lock. With --json it prints one line, and none when it
cannot run, whose message goes to stderr.

The score is about the memory files that git shares. It starts at 100. Each error takes a fifth of the points left, and so
do a file whose text Claude does not get, a likely secret, a private file and hidden text. Each other warning takes a
twentieth. Notes, findings marked (local) and the checks of the install take nothing. --badge prints the score as
Markdown for a README and nothing else.

--live starts the Claude Code on this computer once, in a made-up project in the temporary folder, and says which hooks
it called. No conversation starts, so it costs nothing.`;

interface DoctorFlags {
  readonly strict?: boolean;
  readonly badge?: boolean;
  readonly verbose?: boolean;
  readonly live?: boolean;
}

/** The project doctor looked at, and whether it checked an install or audited a project that never had one. */
interface Checked extends InstallReport, MemoryReport {
  readonly root: string;
  readonly rootReal: string;
  readonly mode: DoctorMode;
}

/** How doctor looks at a project: as an install, or auditing one that never had one. */
export type DoctorMode = 'install' | 'audit';

/** State behind a link, or in a folder no one may read, counts as there: the install checks say what is wrong. */
function hasState(brand: Brand, rootReal: string): boolean {
  try {
    const files = [configPath(brand), lockFilePath(brand)];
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
function hasTraces(brand: Brand, rootReal: string): boolean {
  const at = (folder: string): Stats | undefined => lstatOrUndefined(path.join(rootReal, folder));
  try {
    // Only what the kit commits there counts. Guided fixes make `local/` in a project without the kit too (ADR-0019),
    // and a desktop adds files of its own, such as .DS_Store.
    const isNoFolder = at(brand.stateDir)?.isDirectory() === false;
    return isNoFolder || [brand.hookDir, baseFolder(brand)].some((folder) => at(folder) !== undefined);
  } catch (error) {
    if (isSystemError(error)) return true;
    throw error;
  }
}

function refuseUserFolder(rootReal: string, command: string): never {
  throw new UsageError({
    file: quoted(rootReal),
    location: '',
    problem: 'is in your Claude Code user folder, whose files are your own and no project',
    hint: `pass --cwd an existing project folder, or run ${command} inside one`,
  });
}

/** How `command` looks at a project, as doctor does: an install, or a project that never had one. It refuses the rest. */
export function modeFor(
  { context: { brand, home } }: Session,
  rootReal: string,
  command: string,
): DoctorMode {
  if (hasState(brand, rootReal)) return 'install';
  const above = setUpAbove(brand, rootReal);
  if (above === undefined && !hasTraces(brand, rootReal)) {
    if (isInUserFolder(rootReal, home)) refuseUserFolder(rootReal, command);
    return 'audit';
  }
  const setUpHere: WayOut = {
    hint: `run ${npxLine('setup')} to set the project up, or restore ${brand.stateDir}/ from git`,
    run: [npxLine('setup')],
  };
  throw new UsageError({
    file: configPath(brand),
    location: '',
    problem: 'is missing, and so is the lock, so there is no install to check',
    ...(above === undefined
      ? setUpHere
      : { hint: `run ${command} in ${path.relative(rootReal, above)}, which is set up` }),
  });
}

/** The date in UTC, such as `2026-12-29`, which the audit compares dates in the files with. */
export function todayInUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function audited(home: string, rootReal: string): InstallReport & MemoryReport {
  const project = { root: rootReal, today: todayInUtc() };
  const report = memoryReport(doctorView(rootReal, home), (memory) => auditFindings(memory, project));
  return { ...report, lock: undefined };
}

function installChecked(
  session: Session,
  [root, rootReal]: readonly [string, string],
  isLive: boolean,
): InstallReport & MemoryReport {
  const { context } = session;
  const view = doctorView(rootReal, context.home);
  const programs = context.programsFor(rootReal);
  const { findings, lock, live } = doctorInstall(session, {
    root,
    rootReal,
    view,
    programs,
    installed: (...asked) => context.pluginsFor(rootReal, context.home).installed(...asked),
  });
  const project = { root: rootReal, today: todayInUtc(), install: { lock } };
  const inMemory = memoryReport(view, (memory) => auditFindings(memory, project));
  const seen = isLive ? liveFindings(live, context, programs) : [];
  return { findings: [...findings, ...seen, ...inMemory.findings], scored: inMemory.scored, lock };
}

function refuseLive(problem: string, hint: string, run: readonly string[] = []): never {
  throw new UsageError({ file: '--live', location: '', problem, hint, run });
}

function refuseBadgeWithJson(): never {
  throw new UsageError({
    file: '--badge',
    location: '',
    problem: 'cannot be used with --json',
    hint: 'leave one out; the JSON report has the score too',
  });
}

/** Prints the badge alone, so that stdout can go straight into a README, and says on stderr why there is none. */
function printBadge({ output, brand }: Session['context'], score: MemoryScore): void {
  const badge = scoreBadge(score, brand);
  if (badge === undefined) output.stderr(`No badge, since ${whyNoScore(score)}.\n`);
  else output.stdout(`${badge}\n`);
}

/** What doctor finds in the project the flags name, and how it looked at it. */
function checkedProject(session: Session, isLive = false): Checked {
  const { context } = session;
  const [root, rootReal] = projectRoot(context, session.flags().cwd, WORDS.check);
  const mode = modeFor(session, rootReal, WORDS.check);
  if (mode === 'audit' && isLive) {
    const problem = 'needs a project that is set up, whose hooks it can try';
    refuseLive(problem, `run ${npxLine('setup')} first`, [npxLine('setup')]);
  }
  const report =
    mode === 'audit' ? audited(context.home, rootReal) : installChecked(session, [root, rootReal], isLive);
  return { ...report, root, rootReal, mode };
}

function runBadge(session: Session, strict: boolean): number {
  if (session.flags().json === true) refuseBadgeWithJson();
  const { findings, scored } = checkedProject(session);
  printBadge(session.context, memoryScore(scored));
  return doctorExitCode(findings, strict);
}

/** The command that drafts fixes, where the project has its skill and a finding in a file of the user's takes one. */
function draftCommand({ findings, lock, rootReal }: Checked, brand: Brand): string | undefined {
  if (lock?.modules.includes(DRAFTING_MODULE) !== true) return undefined;
  const isOurs = (file: string | null): boolean =>
    file !== null && lock.files.get(file)?.strategy === 'owned';
  const canDraft = findings.some((finding) => takesDraft(finding) && !isOurs(finding.file));
  const command = canDraft ? skillCommand(rootReal, SLASH.fix, brand, '') : '';
  return command === '' ? undefined : command;
}

function factsOf(checked: Checked, brand: Brand, isVerbose: boolean): CheckFacts {
  const { findings, scored, rootReal, mode } = checked;
  return {
    folder: path.basename(rootReal),
    isSetUp: mode === 'install',
    score: memoryScore(scored),
    findings: reportedFindings(findings),
    problems: findings.filter(({ severity }) => severity !== 'info').length,
    hasUncounted: hasUncounted(scored, findings),
    drafts: draftCommand(checked, brand),
    isVerbose,
  };
}

function reportOf({ info }: Session, strict: boolean, checked: Checked): DoctorReport {
  const { findings: found, scored, lock, root, mode } = checked;
  const findings = reportedFindings(found);
  return {
    reportVersion: REPORT_VERSION,
    command: 'doctor',
    root,
    mode,
    strict,
    kit: { lock: lock === undefined ? null : shown(lock.kit.version), running: info.version },
    grammar: IMPORT_GRAMMAR_VERSION,
    score: { version: SCORE_VERSION, ...memoryScore(scored) },
    findings,
    exitCode: doctorExitCode(findings, strict),
  };
}

function runDoctor(session: Session, { strict = false, verbose = false, live }: DoctorFlags): number {
  const { context, flags } = session;
  const { brand, output } = context;
  const checked = checkedProject(session, live);
  const report = reportOf(session, strict, checked);
  const score = scoreText(checked.scored, checked.findings);
  tell(session, {
    lines: doctorLines(report, brand, reporterFor(context, flags()), score),
    page: (theme) => checkPage(theme, factsOf(checked, brand, verbose), brand),
  });
  if (flags().json === true) output.stdout(jsonLine(report));
  return report.exitCode;
}

/**
 * `doctor`: checks the install and the memory files Claude Code loads, and prints each finding with one fix.
 * It writes nothing, asks nothing and stays offline (ADR-0018).
 * Only `--live` starts Claude Code itself, in a folder of its own.
 */
export const setupDoctor: CommandSetup = (command, session) => {
  command
    .option('--strict', 'Exit 1 on a warning too, such as in CI')
    .option('--badge', 'Print only the score, as a Markdown badge for a README')
    .option('--verbose', 'Show every finding on a terminal, and why each matters')
    .option('--live', 'Also start Claude Code once, at no cost, to see whether it calls the hooks')
    .addHelpText('after', EXIT_HELP)
    .action((flags: DoctorFlags) => {
      const { strict = false, badge = false, live = false } = flags;
      if (badge && live) refuseLive('cannot be used with --badge', 'leave one out');
      session.finish(badge ? runBadge(session, strict) : runDoctor(session, flags));
    });
};
