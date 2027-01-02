import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { offerKeys, PLUGINS } from '../core/json-keys.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { pluginCommands, projectSkillName, skillsPluginId } from '../core/skill-delivery.js';
import { textAfter } from './init-agents.js';
import { hasForeignMarketplace } from './plugin-offer.js';
import type { Planned, Run } from './run.js';

type MovedPlan = Pick<Planned, 'existing' | 'plan' | 'tree' | 'written'>;
type Place = Pick<Run, 'rootReal' | 'brand'>;

// The kit leaves these files to the user, so a command the plugin no longer has would stand there unnoticed.
function oldNameWarnings(planned: MovedPlan, place: Place, names: readonly string[]): string[] {
  const prefix = `${place.brand.pluginName}:`;
  const files = [...planned.tree.keys()].filter((file) => {
    const text = file.endsWith('.md') ? textAfter(place, planned, file) : undefined;
    return names.some((name) => text?.includes(`/${prefix}${name}`));
  });
  if (files.length === 0) return [];
  return [`take "${prefix}" out of the command names in ${files.join(', ')}; the kit does not change them`];
}

// The config loses its key in the same run, so nobody reads this twice.
function movedWarnings(planned: MovedPlan, place: Place): string[] {
  const { existing, tree, written } = planned;
  if (existing?.fromPlugin !== true || !written.includes(configPath(place.brand))) return [];
  const names = [...tree.keys()].flatMap((file) => projectSkillName(file) ?? []);
  const example = names[0] === undefined ? '' : `, such as /${names[0]}`;
  return [
    `the commands now live in this project, without "${place.brand.pluginName}:" in front of their names${example}`,
    ...oldNameWarnings(planned, place, names),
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

/** The entries of the kit's offer that stay in the settings, since the user changed them; named only once. */
export function offerKeptWarnings({ existing, plan }: MovedPlan, brand: Brand): string[] {
  if (existing?.fromPlugin !== true) return [];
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
