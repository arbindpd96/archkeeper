import path from 'node:path';
import { configPath } from '../core/config.js';
import { driftFindings, skillFindings } from '../core/doctor/drift-checks.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { shown } from '../core/doctor/fix-text.js';
import { hookFindings, registeredHooks } from '../core/doctor/hook-checks.js';
import { isPrivatePath } from '../core/doctor/import-target.js';
import type { Found, Install } from '../core/doctor/install.js';
import { UPDATE } from '../core/doctor/kit-fix.js';
import { textOf } from '../core/doctor/project-settings.js';
import { lengthFindings, mcpFindings, settingsFindings } from '../core/doctor/settings-checks.js';
import type { MemoryView } from '../core/doctor/view.js';
import { ArchkeeperError } from '../core/errors.js';
import { blobHashes, emptyLock, type Lock, lockFilePath } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { catalogOwnable } from '../core/ownable.js';
import { pendingSidecars } from '../core/plan-summary.js';
import { withStateBlock } from '../core/plan.js';
import { repositoryRoot } from '../hooks/runtime/git.js';
import { baseFolder } from './blob-store.js';
import type { Session } from './context.js';
import { claudeFindings, nodeFindings, type Programs } from './doctor-programs.js';
import { blobNames, readProjectLock } from './install.js';
import { lstatOrUndefined, readConfined } from './project-files.js';
import { stateFolder } from './update-legacy.js';
import { planUpdateRun } from './update-project.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';
import { gapsIn, gapWords, SAFETY } from './update-warnings.js';

/** What the install checks give: their findings, and the lock, which the memory checks choose their fixes by. */
export interface InstallReport {
  readonly findings: readonly DoctorFinding[];
  /** Undefined where there is none that can be read, or it has git conflict markers. */
  readonly lock: Lock | undefined;
}

/** The project the install checks look at, and the programs they may start. */
export interface InstallPlace {
  readonly root: string;
  readonly rootReal: string;
  readonly view: MemoryView;
  readonly programs: Programs;
}

// Planning asks git what the project ships and reads the user's own settings for update's warnings, which doctor does
// not give: here it starts nothing and never looks in the home folder.
function quietRun(session: Session, { root, rootReal }: InstallPlace): UpdateRun {
  const { context, info } = session;
  const quiet = { home: rootReal, trackedFiles: () => undefined, trackedFolders: () => [] };
  const nothing = (): void => undefined;
  const report = { say: nothing, warn: nothing, paint: (_format: unknown, text: string) => text };
  return {
    session: { ...session, context: { ...context, ...quiet } },
    flags: {},
    root,
    rootReal,
    brand: context.brand,
    kit: { name: context.brand.npmName, version: info.version },
    asking: { interactive: false, yes: false, json: true, prompter: context.prompter, report },
    json: true,
    warnings: [],
  };
}

function lockFinding(file: string, severity: Found['severity'], problem: string, fix: string): Found {
  const why = 'until then doctor cannot compare the install with the kit, its hooks included.';
  return { id: 'INS-03', severity, file, line: null, problem, why, fix };
}

function failure(error: unknown, lockFile: string): Found {
  if (error instanceof RangeError) {
    const problem = 'a JSON file of the project is nested too deeply to read.';
    return lockFinding(lockFile, 'error', problem, `look at ${SETTINGS_FILE} and the kit's own files.`);
  }
  if (!(error instanceof ArchkeeperError)) throw error;
  const { file, location, hint, message } = error;
  const start = `${file}: ${location === '' ? '' : `${location}: `}`.length;
  const problem = shown(message.slice(start, message.indexOf('\nTry: ')));
  const line = /^line (\d+)/.exec(location)?.[1];
  const where = location === '' || line !== undefined ? '' : `${shown(location)} `;
  const found = lockFinding(file, 'error', `${where}${problem}.`, `${shown(hint)}.`);
  return { ...found, line: line === undefined ? null : Number(line) };
}

function stateAt(rootReal: string): Install['state'] {
  return (file) => {
    try {
      return readConfined(rootReal, file, 'read by doctor');
    } catch (error) {
      if (error instanceof ArchkeeperError) return { kind: 'other' };
      throw error;
    }
  };
}

// INS-04: what update would do, one line for all of it, since a project may change what the kit writes every day.
function updateFindings(lock: Lock, planned: UpdatePlanned, { kit, brand }: UpdateRun): Found[] {
  const { version } = lock.kit;
  const running = kit.version;
  const count = planned.written.length;
  if (count === 0 && version === running) return [];
  const older = version === running ? '' : `version ${version} wrote this install, and this is ${running}; `;
  return [
    {
      id: 'INS-04',
      severity: 'info',
      file: lockFilePath(brand),
      line: null,
      problem: `${older}update would change ${String(count)} ${count === 1 ? 'path' : 'paths'}.`,
      why: 'the kit, its config or what it found in the project changed since the last update.',
      fix: `run ${UPDATE} --dry-run to see the changes, then ${UPDATE}.`,
    },
  ];
}

function sidecarFindings(planned: UpdatePlanned, { state }: Install, run: UpdateRun): Found[] {
  return pendingSidecars(planned.plan, run.brand)
    .filter((file) => state(file) !== undefined)
    .map((file) => ({
      id: 'INS-06',
      severity: 'warn',
      file,
      line: null,
      problem: 'this sidecar holds a newer kit version of the file beside it, and waits for your review.',
      why: 'until then you have neither merged the kit’s change nor turned it down.',
      fix: 'merge what you want into the file beside it, then delete this one.',
    }));
}

function blobFindings(rootReal: string, lock: Lock, run: UpdateRun): Found[] {
  const { reading } = stateFolder(rootReal, run.brand);
  const folder = baseFolder(reading);
  const valid = blobNames(rootReal, reading);
  const bad = [...blobHashes(lock)].filter((hash) => !valid.has(hash));
  const broken = bad.find((hash) => lstatOrUndefined(path.join(rootReal, folder, hash)) !== undefined);
  if (bad.length === 0) return [];
  const count = `${String(bad.length)} of the kit's base copies`;
  return [
    {
      id: 'INS-07',
      severity: broken === undefined ? 'warn' : 'error',
      file: broken === undefined ? folder : `${folder}/${broken}`,
      line: null,
      problem: `${count} ${bad.length === 1 ? 'is' : 'are'} missing or not what the name says.`,
      why: 'the kit compares your files with these copies to tell your changes from its own.',
      fix: `restore ${folder}/ from git, and commit it if it was never committed.`,
    },
  ];
}

function safetyFindings(planned: UpdatePlanned, { gaps }: Install, run: UpdateRun): Found[] {
  const why = 'a protection that is off for the whole team should be off on purpose.';
  if (!planned.modules.includes(SAFETY)) {
    const file = configPath(run.brand);
    const problem =
      'the config leaves out the safety module, so no kit guard or deny rule protects the project.';
    const fix = 'nothing is required if that is on purpose; else take safety out of modules.remove.';
    return [{ id: 'INS-10', severity: 'info', file, line: null, problem, why, fix }];
  }
  return gaps.map((gap) => {
    const [problem, fix] = gapWords(gap, run.brand);
    const words = { problem: `${problem}.`, why, fix: `${fix}.` };
    return { id: 'INS-10', severity: 'warn', file: SETTINGS_FILE, line: null, ...words };
  });
}

function comparedFindings(run: UpdateRun, place: InstallPlace, lock: Lock): Found[] {
  const { rootReal, view, programs } = place;
  const { brand, kit } = run;
  const planned = planUpdateRun(run);
  const state = stateAt(rootReal);
  const settings = textOf(view, SETTINGS_FILE);
  const unread = settings === undefined && view.real(SETTINGS_FILE).kind !== 'missing';
  const install: Install = {
    view,
    state,
    lock,
    running: kit.version,
    hookDir: brand.hookDir,
    tree: withStateBlock(planned.tree, brand),
    ownable: catalogOwnable(
      [...run.session.catalog.modules.values()].map(({ manifest }) => manifest),
      brand,
    ),
    held: planned.plan.held ?? new Map(),
    // Settings that are there and cannot be read lack nothing for sure; INS-11 says they are not checked.
    gaps: unread ? [] : gapsIn(run, planned, settings, lock),
    selfTest: programs.selfTest,
  };
  const hooks = registeredHooks(install);
  const skills = skillFindings(install);
  const reported = new Set([...hooks, ...skills.map(({ file }) => file)]);
  return [
    ...updateFindings(lock, planned, run),
    ...driftFindings(install, reported, lockFilePath(brand)),
    ...sidecarFindings(planned, install, run),
    ...blobFindings(rootReal, lock, run),
    ...hookFindings(install, hooks),
    ...skills,
    ...safetyFindings(planned, install, run),
  ];
}

function kitFindings(run: UpdateRun, place: InstallPlace): { found: Found[]; lock: Lock | undefined } {
  let file = lockFilePath(run.brand);
  let lock: Lock | undefined;
  try {
    const { reading } = stateFolder(place.rootReal, run.brand);
    file = lockFilePath(reading);
    const { read } = readProjectLock(place.rootReal, run.kit, reading);
    if (read?.conflicted === true) {
      const problem = 'git left conflict markers in the lock.';
      const fix = `run ${UPDATE}, which rebuilds the lock from both sides, and commit it.`;
      return { found: [lockFinding(file, 'error', problem, fix)], lock };
    }
    lock = read?.lock;
    const paths = lock && [...lock.files.keys(), ...lock.blocks.keys(), ...lock.json.keys()];
    if (paths?.some(isPrivatePath) === true) {
      const problem = 'the lock lists a file whose name says it holds secrets, which the kit never writes.';
      return { found: [lockFinding(file, 'error', problem, 'restore lock.json from git.')], lock };
    }
    const none = lockFinding(file, 'warn', 'the project has no lock.', `run ${UPDATE}, which writes it.`);
    const found = comparedFindings(run, place, lock ?? emptyLock(run.kit));
    return { found: lock === undefined ? [none, ...found] : found, lock };
  } catch (error) {
    return { found: [failure(error, file)], lock };
  }
}

// INS-14: git keeps what it tracks whatever an ignore file says, and a backup may hold a token.
function localFindings({ context }: Session, rootReal: string): Found[] {
  if (repositoryRoot(rootReal) === undefined) return [];
  const file = `${context.brand.stateDir}/local`;
  const tracked = context.trackedFolders(rootReal, [file]);
  if (tracked?.length === 0) return [];
  const unknown = tracked === undefined;
  return [
    {
      id: 'INS-14',
      severity: unknown ? 'info' : 'warn',
      file,
      line: null,
      problem: unknown
        ? 'git gave no answer, so doctor cannot tell whether this folder is committed.'
        : 'git tracks files in this folder, which is for this machine only.',
      why: 'it holds backups of your files, which may have tokens in them.',
      fix: unknown ? `run git ls-files ${file}.` : `run git rm -r --cached ${file} and commit.`,
    },
  ];
}

/**
 * Checks the kit's install in a project (#42): INS-01 and INS-02 for the programs on this machine, INS-03 to INS-10
 * for the lock, the kit's files and its guards against what the running kit would write, INS-11 to INS-14 for the
 * settings, the MCP servers, CLAUDE.md and the state folder. It writes nothing and starts only git, `node --version`,
 * `claude --version` and the self-test of each hook that is exactly the running kit's.
 */
export function doctorInstall(session: Session, place: InstallPlace): InstallReport {
  const { view, programs, rootReal } = place;
  const run = quietRun(session, place);
  const { found, lock } = kitFindings(run, place);
  const all = [
    ...found,
    ...settingsFindings(view, run.brand.hookDir),
    ...mcpFindings(view),
    ...lengthFindings(view),
    ...localFindings(session, rootReal),
  ];
  const { ignored } = view.ignored([...new Set(all.map(({ file }) => file))]);
  return {
    findings: [
      ...nodeFindings(programs.version('node')),
      ...claudeFindings(programs.version('claude')),
      ...all.map((one) => ({ ...one, local: ignored.has(one.file) })),
    ],
    lock,
  };
}
