import type { SkillSource } from '../core/config-schema.js';
import { detectStack } from '../core/detect.js';
import { UsageError } from '../core/errors.js';
import { emptyLock, lockFilePath } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { waitingConflicts } from '../core/merge3/open-conflicts.js';
import { catalogCreateOnly, catalogOwnable } from '../core/ownable.js';
import { type Plan, withStateBlock } from '../core/plan.js';
import type { RenderTree } from '../core/render.js';
import type { Resolution } from '../core/resolve.js';
import { planRestore } from '../core/restore-plan.js';
import { isSkillCopy } from '../core/skill-delivery.js';
import { quoted } from '../core/text.js';
import { planUpdate } from '../core/update-plan.js';
import { plannedWrites } from './apply-changes.js';
import { ownedHooks } from './init-answers.js';
import { type NextConfig, withConfig } from './init-config.js';
import { toolRisks } from './init-config-commands.js';
import { settleLint, withoutKitLint } from './init-lint.js';
import { optOutsOf, unknownOptOutReports, unrecordedOptOuts } from './init-opt-out.js';
import { warnProblems } from './init-report.js';
import { initValues } from './init-values.js';
import { baseTexts } from './install.js';
import { renderedTree, treeToWrite, withoutLinkedCopies } from './kit-tree.js';
import { offeredTree } from './plugin-offer.js';
import { presentIgnoreTargets } from './project-files.js';
import { projectView } from './project-view.js';
import { settleSlashNames } from './slash-clashes.js';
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

// The catalog's Ownable, selected modules or not, so what a module the config now leaves out wrote goes while the
// user left it as the kit wrote it (ADR-0014), and the config joins the plan; a legacy install moves to the current
// names (ADR-0012); --restore puts back one path and changes nothing else.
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
  const ownable = catalogOwnable(manifests, run.brand);
  const ignored = presentIgnoreTargets(run.rootReal, project.lock, snapshot, state.folder.reading);
  const createOnly = catalogCreateOnly(manifests, run.brand);
  const merge = { bases, conflicts: run.flags.conflict ?? 'markers' };
  const lock = withoutLinkedCopies(run.rootReal, tree, project.lock);
  const input = { tree, snapshot, lock, ownable, legacyFiles, ignored };
  const plan = planUpdate(input, { ...context, createOnly, merge });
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
    .find((one) => !known.has(one.id) && catalogOwnable([{ ...one, retired: [] }], brand)(restore));
  if (owner === undefined) return;
  throw new UsageError({
    file: '--restore',
    location: quoted(restore),
    problem: `belongs to ${owner.id}, a module that is off`,
    hint: `run modules enable ${owner.id}`,
  });
}

// A skill the plugin brings is no file of the project, so there is nothing to put back.
function refuseDelivered(restore: string | undefined, source: SkillSource): void {
  if (restore === undefined || source === 'local' || !isSkillCopy(restore)) return;
  throw new UsageError({
    file: '--restore',
    location: quoted(restore),
    problem: 'is a skill, and the config takes the skills from the plugin',
    hint: 'run init --skills local to have the skills in the project again',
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

/**
 * Plans one update (#40): reads the config and the lock, detects the stack, settles the config without asking,
 * renders with the running kit, and plans with `planUpdate` and the catalog's `Ownable`, the config joining the plan
 * when it changes, and the lock as read recorded as expected. Every warning on the way goes to the run's reporter.
 */
export function planUpdateRun(run: UpdateRun): UpdatePlanned {
  const state = readUpdateState(run);
  const { report } = run.asking;
  const lock = lockAsRead(state);
  const profile = detectStack(withoutKitLint(projectView(run.rootReal), lock));
  warnProblems(report, profile.warnings);
  const settled = updateSettled(run, profile, state.existing);
  const { next, stack, tools, options, resolution } = settled;
  warnProblems(report, settled.warnings);
  const kits = resolution.modules;
  warnProblems(report, unknownOptOutReports(kits, options, run.brand));
  const modules = kits.map((kit) => kit.manifest.id);
  const { skills } = next.config;
  const values = initValues(run, profile, stack, { kits, lock, skills });
  const rendered = renderedTree(kits, { stack, options, tools, values }, skills, run.brand);
  const linted = settleLint(run.rootReal, profile, lock, rendered).tree;
  const settledNames = settleSlashNames(run.rootReal, linted, lock, run.flags.restore);
  const tree = offeredTree(run, treeToWrite(run, settledNames.tree), next.config);
  refuseDelivered(run.flags.restore, skills);
  refuseOffModule(run, tree, resolution);
  const project = readProject(run, tree, state);
  const plan = updatePlan(run, { tree, project, modules, state, next });
  const optedOut = unrecordedOptOuts(optOutsOf(kits, options, run.brand), project.lock, plan.ops);
  const hooksKept = ownedHooks(plan.lock, run.brand);
  const { existing } = state;
  const { dropped } = resolution;
  const written = writtenBy(run, plan);
  const planned = { profile, existing, next, stack, modules, dropped, tree, plan, written, optedOut };
  const from = project.lock?.kit.version ?? null;
  const lockFormat = project.lock?.lockfileVersion;
  const risks = toolRisks(run, { modules, hooksKept, next });
  const settings = settingsAfter(plan, project);
  const before = { previousLock: project.lock, lockFormat, hooksKept, slashClashes: settledNames.clashes };
  return { ...planned, ...before, options, from, settings, ...risks };
}
