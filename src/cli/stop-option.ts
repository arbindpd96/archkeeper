import type { ProjectConfig } from '../core/config-schema.js';
import { isStringList } from '../core/text.js';

/** The module of the stop check, and the name of its hook. */
export const STOP_CHECK = 'stop-check';
/** The option of that module that holds the command it runs. */
export const STOP_OPTION = 'checks.stop';

/**
 * The command a config gives the stop check; undefined while the config does not say.
 * An empty list is a recorded no, so it is never asked about again; a value that is no command counts as one.
 */
export function stopCommand(config: ProjectConfig | undefined): string[] | undefined {
  const value = config?.options[STOP_CHECK]?.[STOP_OPTION];
  if (value === undefined) return undefined;
  return isStringList(value) ? value : [];
}
