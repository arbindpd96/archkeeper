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

// Claude Code switches a plugin of this scope off once no settings of the project name it, and update says so.
function isOff({ view }: Install, scope: string, id: string): boolean {
  if (scope !== 'project') return false;
  return ![SETTINGS_FILE, LOCAL_SETTINGS_FILE].some((file) =>
    isTrueAt(textOf(view, file), 'enabledPlugins', id),
  );
}

/**
 * INS-16: a plugin from before 0.4.0 that is on, and brings each command a second time.
 * The record is in the home folder, so it is read only when a kit skill is there to be twice.
 */
export function oldPluginCheck(install: Install, place: SkillPlace, brand: Brand): Found[] {
  if (place.foreign || projectSkills(install).length === 0) return [];
  const id = skillsPluginId(brand);
  const plugin = place.installed(id);
  if (plugin === undefined || isOff(install, plugin.scope, id)) return [];
  return oldPluginFindings(configPath(brand), plugin);
}
