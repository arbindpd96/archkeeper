import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { Found, Install } from '../core/doctor/install.js';
import { textOf } from '../core/doctor/project-settings.js';
import { oldPluginFindings, projectSkills } from '../core/doctor/skill-copies.js';
import { isTrueAt } from '../core/json.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { skillsPluginId } from '../core/skill-delivery.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import type { ClaudePlugins } from './compose-install.js';

/** What INS-16 asks this machine: which plugins Claude Code recorded. */
export interface SkillPlace {
  readonly installed: ClaudePlugins['installed'];
  /** Whether another marketplace has the kit's name, so that an update could bring that one's plugin. */
  readonly foreign: boolean;
}

// Claude Code keeps the record of an install that no settings of the project name any more, but it is off.
// So the install whose own settings name the plugin counts first, then one that the other file switches on.
function installThatIsOn(
  { view }: Install,
  { installed }: SkillPlace,
  id: string,
): ReturnType<typeof installed> {
  const isNamedIn = (file: string): boolean => isTrueAt(textOf(view, file), 'enabledPlugins', id);
  const named = new Map([
    ['project', isNamedIn(SETTINGS_FILE)],
    ['local', isNamedIn(LOCAL_SETTINGS_FILE)],
  ]);
  const isNamed = [...named.values()].includes(true);
  return installed(id, (scope) => named.get(scope) ?? true) ?? (isNamed ? installed(id) : undefined);
}

/**
 * INS-16: a plugin from before 0.4.0 that is on, and brings each command a second time.
 * The record is in the home folder, so it is read only when a kit skill is there to be twice.
 */
export function oldPluginCheck(install: Install, place: SkillPlace, brand: Brand): Found[] {
  if (place.foreign || projectSkills(install).length === 0) return [];
  const id = skillsPluginId(brand);
  const plugin = installThatIsOn(install, place, id);
  return plugin === undefined ? [] : oldPluginFindings(configPath(brand), plugin);
}
