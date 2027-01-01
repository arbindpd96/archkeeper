import { npxLine } from '../core/command-words.js';
import type { SkillSource } from '../core/config-schema.js';
import { detectStack } from '../core/detect.js';
import { UsageError } from '../core/errors.js';
import { emptyLock, lockFilePath, lockSides } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { waitingConflicts } from '../core/merge3/open-conflicts.js';
import { catalogOwnership } from '../core/ownable.js';
import { type Plan, withStateBlock } from '../core/plan.js';
import type { RenderTree } from '../core/render.js';
import type { Resolution } from '../core/resolve.js';
import { planRestore } from '../core/restore-plan.js';
import { isSkillCopy } from '../core/skill-delivery.js';
import { quoted } from '../core/text.js';
import { planUpdate } from '../core/update-plan.js';
import { plannedWrites } from './apply-changes.js';
import { ownedHooks } from './run.js';
import { type NextConfig, withConfig } from './project-config.js';
import { toolRisks } from './init-config-commands.js';
import { withoutKitLint } from './init-lint.js';
import { unrecordedOptOuts } from './init-opt-out.js';
import { warnProblems } from './reporter.js';
import { baseTexts } from './install.js';
import { withoutLinkedCopies } from './kit-tree.js';
import { presentIgnoreTargets } from './ignored-files.js';
import { projectView } from './project-view.js';
import { renderProject } from './render-project.js';
import { updateSettled } from './update-config.js';
import { withLegacyState } from './update-legacy.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';
import {
  lockAsRead,
  readProject,
  readUpdateState,
  type UpdateProject,
  type UpdateState,
} from './update-state.js';

interface Planning {
  readonly tree: RenderTree;
  readonly project: UpdateProject;
  readonly modules: readonly string[];
  readonly state: UpdateState;
  readonly next: NextConfig;
}

// The apply refuses a lock that changed since it was read, such as one a newer kit wrote meanwhile.
function withLockRead(plan: Plan, run: UpdateRun, state: UpdateState): Plan {
  return { ...plan, expected: new Map(plan.expected).set(lockFilePath(run.brand), state.hash) };
}

// The Ownership covers modules the config leaves out too, so that what they wrote goes (ADR-0014).
function updatePlan(run: UpdateRun, { tree, project, modules, state, next }: Planning): Plan {
  const context = { kit: run.kit, modules, brand: run.brand };
  const { restore } = run.flags;
  const { snapshot, legacyFiles } = project;
  const bases = baseTexts(run.rootReal, state.folder.reading, project.lock);
  if (restore !== undefined) {
    const lock = project.lock ?? emptyLock(run.kit, modules);
    const plan = planRestore(restore, { tree, snapshot, lock }, context);
    const after = { snapshot, writes: plan.writes, lock: plan.lock, bases, brand: run.brand };
    const open = waitingConflicts({ ...after, tree: withStateBlock(tree, run.brand) });
    return withLockRead({ ...plan, ...open }, run, state);
  }
  const manifests = [...run.session.catalog.modules.values()].map((kit) => kit.manifest);
  const ownership = catalogOwnership(manifests, run.brand);
  const ignored = presentIgnoreTargets(run.rootReal, project.lock, snapshot, state.folder.reading);
  const merge = { bases, conflicts: run.flags.conflict ?? 'markers' };
  const lock = withoutLinkedCopies(run.rootReal, tree, project.lock);
  const input = { tree, snapshot, lock, ownership, legacyFiles, ignored };
  const plan = planUpdate(input, { ...context, merge });
  const configured = withLockRead(withConfig(plan, next, state.existing, run.brand), run, state);
  return withLegacyState(configured, plan.left, state, run.brand);
}

// A path only a module that is off writes comes back with the module; one a missing tool leaves out would not.
function refuseOffModule(run: UpdateRun, tree: RenderTree, { modules, dropped }: Resolution): void {
  const { restore } = run.flags;
  if (restore === undefined || tree.has(restore)) return;
  const known = new Set([...modules.map((kit) => kit.manifest.id), ...dropped.map(({ id }) => id)]);
  const brand = { ...run.brand, legacySlugs: [] };
  const owner = [...run.session.catalog.modules.values()]
    .map((kit) => kit.manifest)
    .find((one) => !known.has(one.id) && catalogOwnership([{ ...one, retired: [] }], brand).owns(restore));
  if (owner === undefined) return;
  throw new UsageError({
    file: '--restore',
    location: quoted(restore),
    problem: `belongs to ${owner.id}, a module that is off`,
    hint: `run ${npxLine('parts', 'on', owner.id)}`,
  });
}

// A skill the plugin brings is no file of the project, so there is nothing to put back.
function refuseDelivered(restore: string | undefined, source: SkillSource): void {
  if (restore === undefined || source === 'local' || !isSkillCopy(restore)) return;
  throw new UsageError({
    file: '--restore',
    location: quoted(restore),
    problem: 'is a skill, and the config takes the skills from the plugin',
    hint: `run ${npxLine('setup', '--skills', 'local')} to have the skills in the project again`,
  });
}

// A restore with nothing to put back writes nothing, not even a lock whose bases it would refresh.
function writtenBy(run: UpdateRun, plan: Plan): string[] {
  const { restore } = run.flags;
  if (restore !== undefined && !plan.writes.has(restore)) return [];
  return plannedWrites(run.rootReal, plan, run.brand);
}

function settingsAfter(plan: Plan, project: UpdateProject): string | undefined {
  const written = plan.writes.get(SETTINGS_FILE);
  if (written !== undefined) return written ?? undefined;
  const state = project.snapshot.get(SETTINGS_FILE);
  return state?.kind === 'file' ? state.content : undefined;
}

/** Plans one update without asking or writing; every warning on the way goes to the run's reporter. */
export function planUpdateRun(run: UpdateRun): UpdatePlanned {
  const state = readUpdateState(run);
  const { report } = run.asking;
  const lock = lockAsRead(state);
  const profile = detectStack(withoutKitLint(projectView(run.rootReal), lock));
  warnProblems(report, profile.warnings);
  const settled = updateSettled(run, profile, state.existing);
  const { next, stack, options, resolution } = settled;
  warnProblems(report, settled.warnings);
  const { restore } = run.flags;
  const locks = lockSides(state.read);
  const rendered = renderProject(run, settled, { profile, lock, locks, restore });
  const { tree, modules, optOuts, slashClashes } = rendered;
  refuseDelivered(run.flags.restore, next.config.skills);
  refuseOffModule(run, tree, resolution);
  const project = readProject(run, tree, state);
  const plan = updatePlan(run, { tree, project, modules, state, next });
  const optedOut = unrecordedOptOuts(optOuts, project.lock, plan.ops);
  const hooksKept = ownedHooks(plan.lock, run.brand);
  const { existing } = state;
  const { dropped } = resolution;
  const written = writtenBy(run, plan);
  const planned = { profile, existing, next, stack, modules, dropped, tree, plan, written, optedOut };
  const from = project.lock?.kit.version ?? null;
  const lockFormat = project.lock?.lockfileVersion;
  const risks = toolRisks(run, { modules, hooksKept, next });
  const settings = settingsAfter(plan, project);
  const before = { previousLock: project.lock, lockFormat, hooksKept, slashClashes };
  return { ...planned, ...before, options, from, settings, ...risks };
}
