import { BRAND } from '../brand.js';
import { pluginUpdateCommands, projectSkillName } from '../skill-delivery.js';
import { compareVersions } from '../version.js';
import type { Found, Install } from './install.js';
import { UPDATE } from './kit-fix.js';

/** The first version of the plugin that leaves the kit's commands to the project (ADR-0024). */
const WITHOUT_COMMANDS = '0.4.0';

/** The kit's skills in `.claude/skills/`, by path, links too, whatever the user changed; none the kit never wrote. */
export function projectSkills({ lock, state, ownable }: Install): string[] {
  return [...lock.files]
    .filter(([file, { base }]) => base !== null && projectSkillName(file) !== undefined && ownable(file))
    .map(([file]) => file)
    .filter((file) => ['file', 'symlink'].includes(state(file)?.kind ?? ''));
}

/** INS-16: an installed plugin that still brings the commands the project has; none where its version is unknown. */
export function oldPluginFindings(
  file: string,
  { scope, version }: { readonly scope: string; readonly version: string | undefined },
): Found[] {
  if (version === undefined || compareVersions(version, WITHOUT_COMMANDS) >= 0) return [];
  // A plugin of the user serves their other projects too, which would lose their commands with it.
  const first =
    scope === 'user' ? `first run ${UPDATE} in your other projects with ${BRAND.displayName}, then ` : '';
  return [
    {
      id: 'INS-16',
      severity: 'warn',
      file,
      line: null,
      problem:
        `your plugin has version ${version}, which still brings ${BRAND.displayName}'s commands, so Claude Code has each of ` +
        `them twice: from the project, and with ${BRAND.pluginName}: in front of its name.`,
      why: 'both descriptions take up context, and the two texts can differ.',
      fix: `${first}run ${pluginUpdateCommands(scope).join(', then ')}, and restart Claude Code.`,
    },
  ];
}
