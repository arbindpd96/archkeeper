import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { Found, Install } from '../core/doctor/install.js';
import { oldPluginFindings, projectSkills } from '../core/doctor/skill-copies.js';
import { skillsPluginId } from '../core/skill-delivery.js';
import type { ClaudePlugins } from './compose-install.js';

/** What INS-16 asks this machine: which plugins Claude Code recorded. */
export interface SkillPlace {
  readonly installed: ClaudePlugins['installed'];
  /** Whether another marketplace has the kit's name, so that an update could bring that one's plugin. */
  readonly foreign: boolean;
}

/**
 * INS-16: a plugin from before 0.4.0, which brings each command a second time.
 * The record is in the home folder, so it is read only when a kit skill is there to be twice.
 */
export function oldPluginCheck(install: Install, place: SkillPlace, brand: Brand): Found[] {
  if (place.foreign || projectSkills(install).length === 0) return [];
  const plugin = place.installed(skillsPluginId(brand));
  return plugin === undefined ? [] : oldPluginFindings(configPath(brand), plugin);
}
