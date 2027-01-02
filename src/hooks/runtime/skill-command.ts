import { existsSync } from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../../core/brand.js';
import { formerName } from '../../core/slash-names.js';
import { isRecord } from '../../core/text.js';
import { readConfig } from './options.js';

/**
 * The command that runs a kit skill in this project: the plugin puts its own name first (ADR-0016), and a skill that
 * kept its old name, since the short one is the user's own command, goes by that.
 */
export function skillCommand(projectDir: string, skill: string, brand: Brand = BRAND): string {
  const read = readConfig(projectDir, brand);
  const isPlugin = 'config' in read && isRecord(read.config) && read.config.skills === 'plugin';
  if (isPlugin) return `/${brand.pluginName}:${skill}`;
  const former = formerName(skill);
  const isFormer =
    former !== undefined && existsSync(path.join(projectDir, '.claude/skills', former, 'SKILL.md'));
  return `/${isFormer ? former : skill}`;
}
