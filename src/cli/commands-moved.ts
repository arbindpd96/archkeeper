import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { heldCause } from '../core/held-cause.js';
import { offerKeys, PLUGINS } from '../core/json-keys.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { pluginCommands, projectSkillName, skillsPluginId } from '../core/skill-delivery.js';
import { formerName } from '../core/slash-names.js';
import { goneCommands } from '../core/slash-skills.js';
import { textAfter } from './init-agents.js';
import { hasForeignMarketplace } from './plugin-offer.js';
import { textAt } from './project-files.js';
import type { Planned, Run } from './run.js';

type MovedPlan = Pick<Planned, 'existing' | 'plan' | 'tree' | 'written'>;
type Place = Pick<Run, 'rootReal' | 'brand'>;

// A command as a text names it. Part of a path, such as /adr in docs/adr/0001.md, is none.
const COMMAND = /(?<![\w./~}-])\/[a-z][\w-]*(?::[\w-]+)?(?![\w/-]|[.:]\w)/gu;

function pluginNames(names: readonly string[], { pluginName }: Brand): Map<string, string> {
  return new Map(
    names.flatMap((name) =>
      [name, formerName(name) ?? name].map((old) => [`/${pluginName}:${old}`, `/${name}`] as const),
    ),
  );
}

// The kit leaves these files to the user, so a command that is gone would stand there unnoticed.
function oldNameWarnings(planned: MovedPlan, place: Place, now: ReadonlyMap<string, string>): string[] {
  const used = new Set<string>();
  const files = [...planned.tree.keys()].filter((file) => {
    const text = file.endsWith('.md') ? textAfter(place, planned, file) : undefined;
    const found = (text?.match(COMMAND) ?? []).filter((command) => now.has(command));
    for (const old of found) used.add(old);
    return found.length > 0;
  });
  if (files.length === 0) return [];
  const swaps = [...used].map((old) => `${now.get(old) ?? old} for ${old}`).join(', ');
  return [`write ${swaps} in ${files.join(', ')}; ${place.brand.displayName} does not change them`];
}

// The config loses its key in the same run, so nobody reads this twice.
function movedWarnings(planned: MovedPlan, place: Place): string[] {
  const { existing, tree, written } = planned;
  if (existing?.fromPlugin !== true || !written.includes(configPath(place.brand))) return [];
  const names = [...tree.keys()].flatMap((file) => projectSkillName(file) ?? []);
  const example = names[0] === undefined ? '' : `, such as /${names[0]}`;
  return [
    `the commands now live in this project, without "${place.brand.pluginName}:" in front of their names${example}`,
    ...oldNameWarnings(planned, place, pluginNames(names, place.brand)),
  ];
}

// While another source has the kit's name here, the commands could install that one's plugin.
function wayBack(place: Place): string {
  const { displayName, marketplaceName } = place.brand;
  if (hasForeignMarketplace(place)) {
    return `Each person can install it again once the marketplace ${marketplaceName} names ${displayName}'s own source here`;
  }
  return `To have them again, each person runs: ${pluginCommands(place.brand).join(', then ')}`;
}

function offerGoneWarnings({ plan }: MovedPlan, place: Place): string[] {
  const plugin = offerKeys(place.brand).find((key) => key.startsWith(`${PLUGINS} `));
  const goes = plan.ops.some(
    ({ kind, path, entry }) => kind === 'delete' && path === SETTINGS_FILE && entry === plugin,
  );
  // After a merge the lock can still own an entry that the settings lost before.
  const isThere = (): boolean =>
    textAt(place.rootReal, SETTINGS_FILE)?.includes(skillsPluginId(place.brand)) === true;
  if (!goes || !isThere()) return [];
  return [
    `${place.brand.displayName} no longer offers its plugin in ${SETTINGS_FILE}. Claude Code switches ` +
      `${skillsPluginId(place.brand)} off for everybody who installed it with --scope project, and its five ` +
      `agents with it. ${wayBack(place)}`,
  ];
}

/** The entries of the kit's offer that stay in the settings, since the user changed them; named only once. */
export function offerKeptWarnings({ existing, plan }: MovedPlan, brand: Brand): string[] {
  if (existing?.fromPlugin !== true) return [];
  return plan.ops
    .filter((op) => offerKeys(brand).includes(op.entry ?? '') && heldCause(op) === 'dropped')
    .map(({ path, entry = '', reason }) => `${path} ${entry}: ${reason}`);
}

/**
 * What a project hears once when its commands got other names or came from the plugin (ADR-0024): where they are now.
 * When the kit's offer leaves the settings, also that the plugin goes off for the team and how to get it back.
 */
export function commandsMovedWarnings(planned: MovedPlan, place: Place): string[] {
  return [
    ...oldNameWarnings(planned, place, goneCommands(planned.plan.ops, planned.tree)),
    ...movedWarnings(planned, place),
    ...offerGoneWarnings(planned, place),
  ];
}
