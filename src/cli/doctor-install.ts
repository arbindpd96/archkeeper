import path from 'node:path';
import { configPath } from '../core/config.js';
import { driftFindings, skillFindings } from '../core/doctor/drift-checks.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { named } from '../core/doctor/fix-text.js';
import { hookFindings, registeredHooks } from '../core/doctor/hook-checks.js';
import { isPrivatePath } from '../core/doctor/import-target.js';
import type { Found, Install } from '../core/doctor/install.js';
import { UPDATE } from '../core/doctor/kit-fix.js';
import { overlapFindings } from '../core/doctor/overlap-check.js';
import { isUnread, textOf } from '../core/doctor/project-settings.js';
import { lengthFindings, mcpFindings, settingsFindings } from '../core/doctor/settings-checks.js';
import { updateFindings } from '../core/doctor/update-check.js';
import type { MemoryView } from '../core/doctor/view.js';
import { blobHashes, emptyLock, type Lock, lockFilePath } from '../core/lock.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import { optedOutEntries } from '../core/opt-out.js';
import { moduleOptions } from '../core/options.js';
import { catalogOwnable } from '../core/ownable.js';
import { pendingSidecars } from '../core/plan-summary.js';
import { withStateBlock } from '../core/plan.js';
import { projectValues } from '../core/project-values.js';
import { hookScriptPath } from '../core/render-json.js';
import { renderTemplate } from '../core/template.js';
import { repositoryRoot } from '../system/git.js';
import { agentNoteFindings, untrackAdvice } from './agent-notes.js';
import { baseFolder } from './blob-store.js';
import type { Session } from './context.js';
import { compactionFindings, STEP_LOST } from './doctor-compactions.js';
import { failure, lockFinding, namingConflict } from './doctor-failure.js';
import { claudeFindings, nodeFindings } from './doctor-programs.js';
import { isOuterGit } from './doctor-repository.js';
import { type SkillPlace, skillSourceFindings } from './doctor-skills.js';
import { STOP_CHECK_OFF, stopCheckFindings } from './doctor-stop-check.js';
import { baseTexts, readProjectLock } from './install.js';
import { hasForeignMarketplace, offerFindings } from './plugin-offer.js';
import { lstatOrUndefined, readConfined } from './project-files.js';
import { ignoredPresetFindings } from './permission-warnings.js';
import { isReject } from './update-conflicts.js';
import { stateFolder } from './update-legacy.js';
import { planUpdateRun } from './update-project.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';
import { failClosedIn, gapsIn, gapWords, SAFETY } from './update-warnings.js';

/** Planning parses a JSON file about ten times, so a far larger one than any real one would take many seconds. */
const MOST_JSON_BYTES = 1_048_576;
// Checks about this computer, though the files their findings name are the team's.
const HERE_ONLY = new Set(['INS-16', STOP_CHECK_OFF, STEP_LOST]);

/** What the install checks give: their findings, and the lock, which the memory checks choose their fixes by. */
export interface InstallReport {
  readonly findings: readonly DoctorFinding[];
  /** Undefined where there is none that can be read, or it has git conflict markers. */
  readonly lock: Lock | undefined;
}

/** The project the install checks look at, and the programs they may start. */
export interface InstallPlace extends SkillPlace {
  readonly root: string;
  readonly rootReal: string;
  readonly view: MemoryView;
}

// Planning asks git what the project ships and reads the user's own settings for update's warnings, which doctor does
// not give: here it starts nothing and never looks in the home folder.
function quietRun(session: Session, { root, rootReal }: InstallPlace): UpdateRun {
  const { context, info } = session;
  const quiet = { home: rootReal, trackedFiles: () => undefined, trackedFolders: () => [] };
  const nothing = (): void => undefined;
  const plain = { paint: (_format: unknown, text: string) => text, fold: (text: string) => text };
  return {
    session: { ...session, context: { ...context, ...quiet } },
    command: 'update',
    flags: {},
    root,
    rootReal,
    brand: context.brand,
    kit: { name: context.brand.npmName, version: info.version },
    asking: {
      interactive: false,
      yes: false,
      json: true,
      prompter: context.prompter,
      report: { say: nothing, warn: nothing, ...plain },
    },
    json: true,
    warnings: [],
  };
}

function sidecarFindings(planned: UpdatePlanned, { state }: Install, run: UpdateRun): Found[] {
  return pendingSidecars(planned.plan, run.brand)
    .filter((file) => state(file) !== undefined)
    .map((file) => ({
      id: 'INS-06',
      severity: 'warn',
      file,
      line: null,
      problem: 'this sidecar is the kit’s version, saved beside yours.',
      why: 'it waits for your review.',
      fix: 'merge what you want into the file beside it, then delete this one.',
    }));
}

// What an update left to resolve and the next one would not write itself. A file with blocks is memory, which MEM-18
// covers with the lines of each conflict.
function mergeFindings({ plan }: UpdatePlanned, { tree }: Install): Found[] {
  return (plan.conflicts ?? [])
    .filter((file) => !plan.writes.has(file) && tree.get(file)?.[0]?.blockId === undefined)
    .map((file) => {
      const [problem, fix] = isReject(file)
        ? [
            'this file holds kit changes that update could not merge into your edits.',
            'take what you want into the file beside it, then delete this one.',
          ]
        : [
            'an update left a conflict in this file.',
            'keep what you want of each conflict and delete its marker lines.',
          ];
      return {
        id: 'INS-06',
        severity: 'warn',
        file,
        line: null,
        problem,
        why: 'you and the kit changed the same lines.',
        fix,
      };
    });
}

function blobFindings(rootReal: string, lock: Lock, run: UpdateRun): Found[] {
  const { reading } = stateFolder(rootReal, run.brand);
  const folder = baseFolder(reading);
  const valid = baseTexts(rootReal, reading, lock);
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
      why: 'the kit tells your changes from its own by these copies.',
      fix: `restore it from git, or ${broken === undefined ? '' : 'delete it and '}run ${UPDATE}.`,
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
  const found = gaps.map((gap): Found => {
    const [problem, fix] = gapWords(gap, run.brand);
    const isShared = gap.why === 'shared';
    const words = {
      problem: `${problem.replace(`${SETTINGS_FILE} `, 'this file ')}.`,
      why: isShared ? 'a later fix to how the kit registers the guard would not reach that group.' : why,
      fix: `${fix.replaceAll('run update', `run ${UPDATE}`)}.`,
    };
    const severity = isShared ? 'info' : 'warn';
    return { id: 'INS-10', severity, file: SETTINGS_FILE, line: null, ...words };
  });
  return [...found, ...optOutFindings(planned, run, why)];
}

/** What optOut leaves out is off for the whole team too, by a line of the config that a commit can add. */
function optOutFindings(planned: UpdatePlanned, run: UpdateRun, why: string): Found[] {
  const safety = run.session.catalog.modules.get(SAFETY)?.manifest;
  if (safety === undefined) return [];
  const out = optedOutEntries(safety, moduleOptions(planned.options, safety), run.brand);
  if (out.length === 0) return [];
  const problem = `options.safety.optOut leaves out ${named(out.map(({ name }) => name))}.`;
  const fix = `nothing is required if that is on purpose; else take it out of optOut and run ${UPDATE}.`;
  return [{ id: 'INS-10', severity: 'info', file: configPath(run.brand), line: null, problem, why, fix }];
}

/** What the checks of a kit's install found, and whether its guards are to refuse a call when one cannot run. */
interface Compared {
  readonly found: readonly Found[];
  readonly strict: boolean;
}

function comparedFindings(run: UpdateRun, place: InstallPlace, lock: Lock): Compared {
  const { rootReal, view, programs } = place;
  const { brand, kit } = run;
  const planned = planUpdateRun(run);
  const settings = textOf(view, SETTINGS_FILE);
  const failClosed = failClosedIn(run, planned);
  const install: Install = {
    view,
    state: (file) => readConfined(rootReal, file, ''),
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
    gaps: isUnread(view, SETTINGS_FILE) ? [] : gapsIn(run, planned, settings, lock),
    refusing: new Set([...failClosed].map((script) => hookScriptPath(script, brand))),
    selfTest: programs.selfTest,
  };
  const hooks = registeredHooks(install);
  const skills = skillFindings(install);
  const skillPlace = { ...place, foreign: hasForeignMarketplace(run) };
  const reported = new Set([...hooks, ...skills.map(({ file }) => file)]);
  const values = projectValues(planned.profile, planned.stack);
  const pending = {
    written: planned.written,
    fromProject: renderTemplate('{{project.reference}}', values, SETTINGS_FILE),
    lacksHook: hooks.some((file) => install.state(file) === undefined),
    oldConfig: planned.existing.current !== planned.existing.text,
  };
  const found = [
    ...updateFindings(install, pending, brand),
    ...driftFindings(install, reported, lockFilePath(brand)),
    ...sidecarFindings(planned, install, run),
    ...mergeFindings(planned, install),
    ...blobFindings(rootReal, lock, run),
    ...hookFindings(install, hooks),
    ...skills,
    ...overlapFindings(install, planned.next.config.compose, run.session.catalog.compose),
    ...skillSourceFindings(planned.next.config.skills, install, skillPlace, brand),
    ...offerFindings(run, planned.next.config),
    ...safetyFindings(planned, install, run),
    ...ignoredPresetFindings(planned, brand),
    ...stopCheckFindings(run, planned),
  ];
  return { found, strict: failClosed.size > 0 };
}

/** What doctor compares nothing for: a lock that names a private file, or a JSON file too large to plan with. */
function refusal(view: MemoryView, lock: Lock | undefined, lockFile: string): Found | undefined {
  const paths = lock && [...lock.files.keys(), ...lock.blocks.keys(), ...lock.json.keys()];
  if (paths?.some(isPrivatePath) === true) {
    const problem = 'the lock lists a file whose name says it holds secrets.';
    return lockFinding(lockFile, 'error', problem, 'restore lock.json from git.');
  }
  const large = [SETTINGS_FILE, MCP_FILE].find((file) => (view.size(file) ?? 0) > MOST_JSON_BYTES);
  if (large === undefined) return undefined;
  const fix = 'see in git what made it grow, and take that out.';
  return lockFinding(large, 'error', 'this file is over 1 MiB.', fix);
}

function kitFindings(
  run: UpdateRun,
  place: InstallPlace,
): { readonly found: readonly Found[]; readonly lock: Lock | undefined; readonly strict?: boolean } {
  const { rootReal } = place;
  let lock: Lock | undefined;
  try {
    const { reading } = stateFolder(rootReal, run.brand);
    const file = lockFilePath(reading);
    const { read } = readProjectLock(rootReal, run.kit, reading);
    if (read?.conflicted === true) {
      const problem = 'git left conflict markers in the lock.';
      const fix = `run ${UPDATE}, which rebuilds the lock from both sides, and commit it.`;
      return { found: [lockFinding(file, 'error', problem, fix)], lock };
    }
    lock = read?.lock;
    const refused = refusal(place.view, lock, file);
    if (refused !== undefined) return { found: [refused], lock };
    const none = lockFinding(file, 'warn', 'the project has no lock.', `run ${UPDATE}, which writes it.`);
    const { found, strict } = comparedFindings(run, place, lock ?? emptyLock(run.kit));
    return { found: lock === undefined ? [none, ...found] : found, lock, strict };
  } catch (error) {
    const failed = failure(error, rootReal, lockFilePath(run.brand));
    return { found: [namingConflict(failed, (file) => place.view.read(file))], lock };
  }
}

// INS-14: git keeps what it tracks whatever an ignore file says, and a backup may hold a token.
function localFindings({ context }: Session, rootReal: string): Found[] {
  if (repositoryRoot(rootReal) === undefined) return [];
  const file = `${context.brand.stateDir}/local`;
  const tracked = isOuterGit(rootReal) ? undefined : context.trackedFolders(rootReal, [file]);
  if (tracked?.length === 0) return [];
  const unknown = tracked === undefined;
  return [
    {
      id: 'INS-14',
      severity: unknown ? 'info' : 'warn',
      file,
      line: null,
      problem: unknown
        ? 'git did not say whether this folder is committed.'
        : 'git tracks files in this folder, which is for this machine only.',
      why: 'its backups of your files may hold tokens.',
      fix: unknown ? `run git ls-files ${file}.` : `${untrackAdvice(file)}.`,
    },
  ];
}

/**
 * Checks the kit's install in a project (#42): INS-01 and INS-02 for the programs on this machine, INS-03 to INS-10
 * for the lock, the kit's files and its guards against what the running kit would write, INS-11 to INS-14 for the
 * settings, the MCP servers, CLAUDE.md and the state folder, INS-15 for a skill name that a chosen tool uses too,
 * INS-16 for the plugin that brings the skills, INS-17 for a stop check nobody agreed to here, INS-18 for notes of the
 * user's agents that git shares, INS-19 for settings that stand against the plugin, and MEM-41 for next steps that a
 * compaction lost. It writes nothing and starts only git, `node --version`, `claude --version` and the self-test of each
 * hook that is exactly the running kit's.
 */
export function doctorInstall(session: Session, place: InstallPlace): InstallReport {
  const { view, programs, rootReal } = place;
  const run = quietRun(session, place);
  const { found, lock, strict } = kitFindings(run, place);
  const all = [
    ...found,
    ...settingsFindings(view, run.brand.hookDir),
    ...mcpFindings(view),
    ...lengthFindings(view),
    ...localFindings(session, rootReal),
    ...compactionFindings(rootReal, run.brand),
  ];
  const { ignored } = view.ignored([...new Set(all.map(({ file }) => file))]);
  return {
    findings: [
      ...nodeFindings(programs.version('node'), strict),
      ...claudeFindings(programs.version('claude'), strict),
      ...all.map((one) => ({ ...one, local: HERE_ONLY.has(one.id) || ignored.has(one.file) })),
      ...agentNoteFindings(session.context, view, rootReal),
    ],
    lock,
  };
}
