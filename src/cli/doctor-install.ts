import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { driftFindings, skillFindings } from '../core/doctor/drift-checks.js';
import { duplicateSkillFindings, projectSkills } from '../core/doctor/skill-copies.js';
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
import { skillsPluginId } from '../core/skill-delivery.js';
import { pendingSidecars } from '../core/plan-summary.js';
import { withStateBlock } from '../core/plan.js';
import { projectValues } from '../core/project-values.js';
import { renderTemplate } from '../core/template.js';
import { repositoryRoot } from '../hooks/runtime/git.js';
import { baseFolder } from './blob-store.js';
import type { Session } from './context.js';
import { failure, lockFinding } from './doctor-failure.js';
import { claudeFindings, nodeFindings, type Programs } from './doctor-programs.js';
import { isOuterGit } from './doctor-repository.js';
import { baseTexts, readProjectLock } from './install.js';
import { lstatOrUndefined, readConfined } from './project-files.js';
import { isReject } from './update-conflicts.js';
import { stateFolder } from './update-legacy.js';
import { planUpdateRun } from './update-project.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';
import { gapsIn, gapWords, SAFETY } from './update-warnings.js';

/** Planning parses a JSON file about ten times, so a far larger one than any real one would take many seconds. */
const MOST_JSON_BYTES = 1_048_576;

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
  /** Whether Claude Code's own record has a plugin installed for this project or this user. */
  readonly hasPlugin: (id: string) => boolean;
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
    command: 'update',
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

function sidecarFindings(planned: UpdatePlanned, { state }: Install, run: UpdateRun): Found[] {
  return pendingSidecars(planned.plan, run.brand)
    .filter((file) => state(file) !== undefined)
    .map((file) => ({
      id: 'INS-06',
      severity: 'warn',
      file,
      line: null,
      problem: 'this sidecar holds the kit’s version of the file beside it.',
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
    const words = {
      problem: `${problem.replace(`${SETTINGS_FILE} `, 'this file ')}.`,
      why,
      fix: `${fix.replaceAll('run update', `run ${UPDATE}`)}.`,
    };
    return { id: 'INS-10', severity: 'warn', file: SETTINGS_FILE, line: null, ...words };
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

// INS-16: the record is in the home folder, so it is read only when a kit skill is there to be twice.
function duplicateFindings(
  planned: UpdatePlanned,
  install: Install,
  place: InstallPlace,
  brand: Brand,
): Found[] {
  const skills = projectSkills(install);
  if (skills.length === 0 || !place.hasPlugin(skillsPluginId(brand))) return [];
  return duplicateSkillFindings(skills, planned.next.config.skills);
}

function comparedFindings(run: UpdateRun, place: InstallPlace, lock: Lock): Found[] {
  const { rootReal, view, programs } = place;
  const { brand, kit } = run;
  const planned = planUpdateRun(run);
  const settings = textOf(view, SETTINGS_FILE);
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
    selfTest: programs.selfTest,
  };
  const hooks = registeredHooks(install);
  const skills = skillFindings(install);
  const reported = new Set([...hooks, ...skills.map(({ file }) => file)]);
  const pending = {
    written: planned.written,
    fromProject: renderTemplate(
      '{{project.reference}}',
      projectValues(planned.profile, planned.stack),
      SETTINGS_FILE,
    ),
    lacksHook: hooks.some((file) => install.state(file) === undefined),
    oldConfig: planned.existing.current !== planned.existing.text,
  };
  return [
    ...updateFindings(install, pending, brand),
    ...driftFindings(install, reported, lockFilePath(brand)),
    ...sidecarFindings(planned, install, run),
    ...mergeFindings(planned, install),
    ...blobFindings(rootReal, lock, run),
    ...hookFindings(install, hooks),
    ...skills,
    ...overlapFindings(install, planned.next.config.compose, run.session.catalog.compose),
    ...duplicateFindings(planned, install, place, brand),
    ...safetyFindings(planned, install, run),
  ];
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

function kitFindings(run: UpdateRun, place: InstallPlace): { found: Found[]; lock: Lock | undefined } {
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
    const found = comparedFindings(run, place, lock ?? emptyLock(run.kit));
    return { found: lock === undefined ? [none, ...found] : found, lock };
  } catch (error) {
    return { found: [failure(error, rootReal, lockFilePath(run.brand))], lock };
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
      fix: unknown ? `run git ls-files ${file}.` : `run git rm -r --cached ${file} and commit.`,
    },
  ];
}

/**
 * Checks the kit's install in a project (#42): INS-01 and INS-02 for the programs on this machine, INS-03 to INS-10
 * for the lock, the kit's files and its guards against what the running kit would write, INS-11 to INS-14 for the
 * settings, the MCP servers, CLAUDE.md and the state folder, INS-15 for a skill name that a chosen tool uses too, and
 * INS-16 for skills the plugin brings too. It writes nothing and starts only git, `node --version`, `claude --version`
 * and the self-test of each hook that is exactly the running kit's.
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
      ...all.map((one) => ({ ...one, local: one.id === 'INS-16' || ignored.has(one.file) })),
    ],
    lock,
  };
}
