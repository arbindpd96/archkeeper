import { detectStack } from '../core/detect.js';
import { lockFilePath } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { catalogOwnable } from '../core/ownable.js';
import type { Plan } from '../core/plan.js';
import { render, type RenderTree } from '../core/render.js';
import { planUpdate } from '../core/update-plan.js';
import { plannedWrites } from './apply-changes.js';
import { ownedHooks } from './init-answers.js';
import { withConfig } from './init-config.js';
import { toolRisks } from './init-config-commands.js';
import { optOutsOf, unknownOptOutReports, unrecordedOptOuts } from './init-opt-out.js';
import { warnProblems } from './init-report.js';
import { initValues } from './init-values.js';
import { treeToWrite } from './kit-tree.js';
import { projectView } from './project-view.js';
import { updateSettled } from './update-config.js';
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
}

// The catalog's Ownable, selected modules or not, so what a module the config now leaves out wrote goes while the
// user left it as the kit wrote it (ADR-0014).
function updatePlan(run: UpdateRun, { tree, project, modules }: Planning): Plan {
  const manifests = [...run.session.catalog.modules.values()].map((kit) => kit.manifest);
  const ownable = catalogOwnable(manifests, run.brand);
  const context = { kit: run.kit, modules, brand: run.brand };
  return planUpdate({ tree, snapshot: project.snapshot, lock: project.lock, ownable }, context);
}

// The apply refuses a lock that changed since it was read, such as one a newer kit wrote meanwhile.
function withLockRead(plan: Plan, run: UpdateRun, state: UpdateState): Plan {
  return { ...plan, expected: new Map(plan.expected).set(lockFilePath(run.brand), state.hash) };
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
  const profile = detectStack(projectView(run.rootReal));
  warnProblems(report, profile.warnings);
  const settled = updateSettled(run, profile, state.existing);
  const { next, stack, tools, options, resolution } = settled;
  warnProblems(report, settled.warnings);
  const kits = resolution.modules;
  warnProblems(report, unknownOptOutReports(kits, options, run.brand));
  const modules = kits.map((kit) => kit.manifest.id);
  const values = initValues(run, profile, stack, { kits, lock: lockAsRead(state) });
  const tree = treeToWrite(run, render(kits, { stack, options, tools, values }, run.brand));
  const project = readProject(run, tree, state);
  const updated = updatePlan(run, { tree, project, modules });
  const plan = withLockRead(withConfig(updated, next, state.existing, run.brand), run, state);
  const optedOut = unrecordedOptOuts(optOutsOf(kits, options, run.brand), project.lock, plan.ops);
  const hooksKept = ownedHooks(plan.lock, run.brand);
  const { existing } = state;
  const { dropped } = resolution;
  const written = plannedWrites(run.rootReal, plan, run.brand);
  const planned = { profile, existing, next, stack, modules, dropped, tree, plan, written, optedOut };
  const from = project.lock?.kit.version ?? null;
  const risks = toolRisks(run, { modules, hooksKept, next });
  return { ...planned, hooksKept, options, from, settings: settingsAfter(plan, project), ...risks };
}
