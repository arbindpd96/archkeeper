import { BRAND } from '../brand.js';
import { npxLine } from '../command-words.js';
import type { SkillSource } from '../config-schema.js';
import {
  pluginCommands,
  pluginRepository,
  pluginUninstallCommand,
  pluginUpdateCommands,
  projectSkillName,
} from '../skill-delivery.js';
import { compareVersions } from '../version.js';
import type { Found, Install } from './install.js';

const ID = 'INS-16';

/** The kit's skills in `.claude/skills/`, by path, links too, whatever the user changed; none the kit never wrote. */
export function projectSkills({ lock, state, ownable }: Install): string[] {
  return [...lock.files]
    .filter(([file, { base }]) => base !== null && projectSkillName(file) !== undefined && ownable(file))
    .map(([file]) => file)
    .filter((file) => ['file', 'symlink'].includes(state(file)?.kind ?? ''));
}

/**
 * INS-16: each kit skill that Claude Code has twice, from the project and from the installed plugin (ADR-0016). Where
 * the config takes the skills from the plugin, only a copy the user changed is left in the project.
 */
export function duplicateSkillFindings(
  files: readonly string[],
  source: SkillSource,
  scope: string,
): Found[] {
  const fix =
    source === 'plugin'
      ? "delete this file, or keep it if you need your changes; the plugin's skill does not have them."
      : `run ${pluginUninstallCommand(scope)}, or ${npxLine('setup', '--skills', 'plugin')}, which changes the ` +
        'project for everyone: the unchanged copies go, and each person needs the plugin.';
  return files.map((file) => {
    const skill = projectSkillName(file) ?? file;
    return {
      id: ID,
      severity: 'warn',
      file,
      line: null,
      problem: `Claude Code has this skill twice, as /${skill} and as /${BRAND.pluginName}:${skill} from the plugin.`,
      why:
        'both descriptions take up context, and the two texts can differ. A plugin you turned off counts as ' +
        `installed here, and the kit's own comes from ${pluginRepository()} on GitHub.`,
      fix,
    };
  });
}

/** INS-16: the config takes the skills from the plugin, and Claude Code has no record of it on this machine. */
export function missingPluginFinding(file: string, isOffered: boolean): Found {
  return {
    id: ID,
    severity: 'warn',
    file,
    line: null,
    problem: 'the skills come from the plugin, and Claude Code does not have it on this machine.',
    why: `the project's texts and hooks name skills, such as /${BRAND.pluginName}:why, that you don't have.`,
    fix: `run ${pluginCommands(BRAND, isOffered).join(', then ')}, and restart Claude Code.`,
  };
}

/** INS-16: the plugin that brings the skills is older than the running kit; none where its version is unknown. */
export function olderPluginFindings(
  file: string,
  { scope, version }: { readonly scope: string; readonly version: string | undefined },
  running: string,
): Found[] {
  if (version === undefined || compareVersions(version, running) >= 0) return [];
  return [
    {
      id: ID,
      severity: 'warn',
      file,
      line: null,
      problem: `the plugin with the skills is version ${version}, older than this kit (${running}).`,
      why: "the project's texts can name a skill that it does not have yet.",
      fix: `run ${pluginUpdateCommands(scope).join(', then ')}, and restart Claude Code.`,
    },
  ];
}
