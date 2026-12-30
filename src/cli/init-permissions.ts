import { UsageError } from '../core/errors.js';
import type { Catalog } from '../core/loader.js';
import { choiceProblem } from '../core/options.js';
import type { ConfigAnswers } from './init-config.js';

/** The module that holds the permission presets (ADR-0023). */
export const PERMISSIONS = 'permissions';
const FLAG = '--permissions';

function refuse(problem: string, hint: string): never {
  throw new UsageError({ file: FLAG, location: '', problem, hint });
}

/** Checks `--permissions` before anything is read, so a preset this version lacks fails at once with those it has. */
export function checkPermissionsFlag(value: string | undefined, catalog: Catalog): void {
  const spec = catalog.modules.get(PERMISSIONS)?.manifest.options.preset;
  if (value === undefined || spec === undefined) return;
  const refused = choiceProblem(spec, value);
  if (refused !== undefined) refuse(refused.problem, refused.hint);
}

/** The option `--permissions` records, refused while the run leaves out the module that would act on it. */
export function permissionOptions(
  value: string | undefined,
  remove: readonly string[],
): NonNullable<ConfigAnswers['options']> {
  if (value === undefined) return {};
  if (remove.includes(PERMISSIONS)) {
    refuse(
      `has no effect while the ${PERMISSIONS} module is left out`,
      `add it with --modules +${PERMISSIONS}`,
    );
  }
  return { [PERMISSIONS]: { preset: value } };
}
