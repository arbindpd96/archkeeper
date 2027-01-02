import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { offerKeys, PLUGINS } from '../core/json-keys.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { pluginCommands, projectSkillName, skillsPluginId } from '../core/skill-delivery.js';
import { hasForeignMarketplace } from './plugin-offer.js';
import type { Planned, Run } from './run.js';

type MovedPlan = Pick<Planned, 'existing' | 'plan' | 'tree' | 'written'>;
type Place = Pick<Run, 'rootReal' | 'brand'>;

// The config loses its key in the same run, so nobody reads this twice.
function movedWarnings({ existing, tree, written }: MovedPlan, { brand }: Place): string[] {
  if (existing?.fromPlugin !== true || !written.includes(configPath(brand))) return [];
  const [name] = [...tree.keys()].flatMap((file) => projectSkillName(file) ?? []);
  const example = name === undefined ? '' : `, such as /${name}`;
  return [
    `the commands now live in this project, without "${brand.pluginName}:" in front of their names${example}`,
  ];
}

// While another source has the kit's name here, the commands could install that one's plugin.
function wayBack(place: Place): string {
  if (hasForeignMarketplace(place)) {
    return `Each person can install it again once ${place.brand.marketplaceName} names the kit's own source here`;
  }
  return `To have them again, each person runs: ${pluginCommands(place.brand).join(', then ')}`;
}

function offerGoneWarnings({ plan }: MovedPlan, place: Place): string[] {
  const plugin = offerKeys(place.brand).find((key) => key.startsWith(`${PLUGINS} `));
  const goes = plan.ops.some(
    ({ kind, path, entry }) => kind === 'delete' && path === SETTINGS_FILE && entry === plugin,
  );
  if (!goes) return [];
  return [
    `the kit no longer offers its plugin in ${SETTINGS_FILE}. Claude Code switches ` +
      `${skillsPluginId(place.brand)} off for everybody who installed it with --scope project, and its five ` +
      `agents with it. ${wayBack(place)}`,
  ];
}

/** The entries of the kit's offer that stay in the settings, since the user changed them. */
export function offerKeptWarnings({ plan }: Pick<Planned, 'plan'>, brand: Brand): string[] {
  return plan.ops
    .filter(({ entry = '', reason }) => offerKeys(brand).includes(entry) && reason.endsWith('kept'))
    .map(({ path, entry = '', reason }) => `${path} ${entry}: ${reason}`);
}

/**
 * What a project hears once when it had the commands from the plugin (ADR-0024): where they are now.
 * When the kit's offer leaves the settings, also that the plugin goes off for the team and how to get it back.
 */
export function commandsMovedWarnings(planned: MovedPlan, place: Place): string[] {
  return [...movedWarnings(planned, place), ...offerGoneWarnings(planned, place)];
}
