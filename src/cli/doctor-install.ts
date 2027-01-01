import { HERE_ONLY } from '../core/doctor/check-traits.js';
import { driftFindings, skillFindings } from '../core/doctor/drift-checks.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { hookFindings, registeredHooks } from '../core/doctor/hook-checks.js';
import { isPrivatePath } from '../core/doctor/import-target.js';
import type { Found, Install } from '../core/doctor/install.js';
import { UPDATE } from '../core/doctor/kit-fix.js';
import { overlapFindings } from '../core/doctor/overlap-check.js';
import { isUnread, textOf } from '../core/doctor/project-settings.js';
import { lengthFindings, mcpFindings, settingsFindings } from '../core/doctor/settings-checks.js';
import { updateFindings } from '../core/doctor/update-check.js';
import type { MemoryView } from '../core/doctor/view.js';
import { emptyLock, type Lock, lockFilePath, lockPaths } from '../core/lock.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import { catalogOwnable } from '../core/ownable.js';
import { withStateBlock } from '../core/plan.js';
import { projectValues } from '../core/project-values.js';
import { hookScriptPath } from '../core/render-json.js';
import { renderTemplate } from '../core/template.js';
import { agentNoteFindings } from './agent-notes.js';
import type { Session } from './context.js';
import { failure, lockFinding, namingConflict } from './doctor-failure.js';
import {
  blobFindings,
  localFindings,
  mergeFindings,
  safetyFindings,
  sidecarFindings,
} from './doctor-install-checks.js';
import { claudeFindings, nodeFindings } from './doctor-programs.js';
import { type SkillPlace, skillSourceFindings } from './doctor-skills.js';
import { stopCheckFindings } from './doctor-stop-check.js';
import { readProjectLock } from './install.js';
import { hasForeignMarketplace, offerFindings } from './plugin-offer.js';
import { readConfined } from './project-files.js';
import { presetFindings } from './permission-warnings.js';
import { kitOf } from './run.js';
import { stateFolder } from './update-legacy.js';
import { planUpdateRun } from './update-project.js';
import type { UpdateRun } from './update-run.js';
import { failClosedIn, gapsIn } from './update-warnings.js';

/** Planning parses a JSON file about ten times, so a far larger one than any real one would take many seconds. */
const MOST_JSON_BYTES = 1_048_576;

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
  const { context } = session;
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
    kit: kitOf(session),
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
    ...presetFindings(run, planned),
    ...stopCheckFindings(run, planned),
  ];
  return { found, strict: failClosed.size > 0 };
}

/** What doctor compares nothing for: a lock that names a private file, or a JSON file too large to plan with. */
function refusal(view: MemoryView, lock: Lock | undefined, lockFile: string): Found | undefined {
  if (lock !== undefined && lockPaths(lock).some(isPrivatePath)) {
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

/**
 * Checks the kit's install in a project (#42): INS-01 and INS-02 for the programs on this machine, INS-03 to INS-10
 * for the lock, the kit's files and its guards against what the running kit would write, INS-11 to INS-14 for the
 * settings, the MCP servers, CLAUDE.md and the state folder, INS-15 for a skill name that a chosen tool uses too,
 * INS-16 for the plugin that brings the skills, INS-17 for a stop check nobody agreed to here, INS-18 for notes of the
 * user's agents that git shares, and INS-19 for settings that stand against the plugin. It writes nothing and starts
 * only git, `node --version`, `claude --version` and the self-test of each hook that is exactly the running kit's.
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
