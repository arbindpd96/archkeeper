import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { lockFilePath } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { moduleOptions } from '../core/options.js';
import { type SafetyGap, safetyGaps } from '../core/safety-gaps.js';
import { confirmApply, goOnWithoutGuards, guardsLeftOut } from './init-answers.js';
import { configCommandWarnings, goOnWithCommands } from './init-config-commands.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

const SAFETY = 'safety';

function gapWarning(gap: SafetyGap, brand: Brand): string {
  const what = `the safety ${gap.key.startsWith('permissions.deny ') ? 'deny rule' : 'guard'} ${gap.name}`;
  const optOut = `options.${SAFETY}.optOut in ${configPath(brand)}`;
  if (gap.why === 'removed') {
    return `${what} is in removed[] of ${lockFilePath(brand)}, so update never adds it back; run update --restore ${SETTINGS_FILE} to put it back, or name it in ${optOut} to leave it out on purpose`;
  }
  return `${SETTINGS_FILE} lacks ${what}; put it back, or name it in ${optOut} to leave it out on purpose`;
}

// Each safety deny rule and guard the planned settings lack or removed[] lists, unless optOut names it (ADR-0014),
// while the module is selected; leaving it out has its own warning.
function gapWarnings(run: UpdateRun, planned: UpdatePlanned): string[] {
  const safety = run.session.catalog.modules.get(SAFETY)?.manifest;
  if (safety === undefined || !planned.modules.includes(SAFETY)) return [];
  const options = moduleOptions(planned.options, safety);
  const gaps = safetyGaps(
    { safety, options, settings: planned.settings, lock: planned.plan.lock },
    run.brand,
  );
  return gaps.map((gap) => gapWarning(gap, run.brand));
}

function leftOutWarnings(planned: UpdatePlanned, brand: Brand): string[] {
  const config = configPath(brand);
  const guards = guardsLeftOut(planned.next.config);
  const optedOut = planned.optedOut;
  return [
    ...(guards.length === 0
      ? []
      : [
          `modules.remove in ${config} leaves out ${guards.join(', ')}, so update removes the guards and deny rules it installed that you did not change, for everyone who runs update with this config`,
        ]),
    ...(optedOut.length === 0
      ? []
      : [
          `optOut in ${config} leaves out ${optedOut.join(', ')}, so update removes these protections for everyone who runs update with this config`,
        ]),
  ];
}

/**
 * The warnings update prints under its plan on every run (#40, ADR-0014, ADR-0015): guard modules the config leaves
 * out and optOut entries the lock does not record yet, each safety deny rule or guard the settings lack or removed[]
 * lists unless optOut names it, then init's warnings about what the hooks would run without asking: the config's
 * commands, the tools a repository ships in `node_modules` or `.venv`, and the sandbox.
 */
export function updateWarnings(run: UpdateRun, planned: UpdatePlanned): string[] {
  return [
    ...leftOutWarnings(planned, run.brand),
    ...gapWarnings(run, planned),
    ...configCommandWarnings(planned, run.brand),
  ];
}

/**
 * Asks before update writes, as init does: about the guards and optOut entries it would take out, then the commands
 * the hooks would run, each defaulting to no on a terminal, then for the yes, which a scripted run gives with --yes.
 */
export async function goAheadUpdate(run: UpdateRun, planned: UpdatePlanned): Promise<boolean> {
  const leftOut = [...guardsLeftOut(planned.next.config), ...planned.optedOut];
  if (!(await goOnWithoutGuards(run.asking, leftOut))) return false;
  if (!(await goOnWithCommands(run.asking, configCommandWarnings(planned, run.brand)))) return false;
  return confirmApply(run.asking, 'update');
}
