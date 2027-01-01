import path from 'node:path';
import type { Brand } from '../core/brand.js';
import type { ProjectConfig } from '../core/config-schema.js';
import type { Found } from '../core/doctor/install.js';
import { UsageError } from '../core/errors.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { isBlocking, type OfferClash, offerClashes, offersPlugin, withOffer } from '../core/plugin-offer.js';
import type { RenderTree } from '../core/render-tree.js';
import { pluginRepository } from '../core/skill-delivery.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { ExistingConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import { settingsTextThroughLinks } from './project-files.js';
import type { Run } from './run.js';

type Place = Pick<Run, 'rootReal' | 'brand'>;

const question = (brand: Brand): string =>
  "Offer the plugin with the kit's skills to everyone on this project? Once a teammate trusts the folder, " +
  `Claude Code adds github.com/${pluginRepository(brand)} as a source of plugins, and they can install it. ` +
  'Whoever controls that repository decides what they get.';

function clashesIn({ rootReal, brand }: Place): OfferClash[] {
  return [SETTINGS_FILE, LOCAL_SETTINGS_FILE].flatMap((file) =>
    offerClashes(file, settingsTextThroughLinks(path.join(rootReal, ...file.split('/'))), brand),
  );
}

/** Whether a settings file of the project names another source under the name of the kit's marketplace. */
export function hasForeignMarketplace(place: Place): boolean {
  return clashesIn(place).some(({ isForeign }) => isForeign);
}

// Another source under the kit's name matters to anyone who types the kit's commands, the rest only with the offer.
function clashesFor(place: Place, config: ProjectConfig): OfferClash[] {
  return clashesIn(place).filter(({ isForeign }) => isForeign || offersPlugin(config));
}

/** What init and update say of settings that stand against the plugin, and leave as they are. */
export function offerWarnings(place: Place, config: ProjectConfig): string[] {
  return clashesFor(place, config).map(({ problem, fix }) => `${problem}; ${fix}`);
}

/** INS-19: settings that stand against the plugin: another marketplace under the kit's name, or an offer that is off. */
export function offerFindings(place: Place, config: ProjectConfig): Found[] {
  return clashesFor(place, config).map(({ file, isForeign, problem, fix }) => ({
    id: 'INS-19',
    severity: isForeign ? 'warn' : 'info',
    file,
    line: null,
    problem: `${problem}.`,
    why: 'a plugin can run programs, whoever wrote it.',
    fix: `${fix}.`,
  }));
}

/** The tree with the offer where the config makes it and nothing in the project's settings stands against it. */
export function offeredTree(place: Place, tree: RenderTree, config: ProjectConfig): RenderTree {
  if (!offersPlugin(config) || clashesIn(place).some(isBlocking)) return tree;
  return withOffer(tree, place.brand);
}

// One question, unless the config has its answer, or what is in the settings would keep the offer out anyway.
function isOpen(run: InitRun, existing: ExistingConfig | undefined): boolean {
  if (!run.asking.interactive || existing?.config.offerPlugin !== undefined) return false;
  return !clashesIn(run).some(isBlocking);
}

/**
 * Whether to offer the plugin to everyone who works on the project: `--offer-plugin` or `--no-offer-plugin`, else, on
 * a terminal, one question that defaults to no and is not asked again once the config has an answer. Undefined leaves
 * the config as it is, as `--yes` alone does; CANCELLED when the user cancels the question.
 */
export async function chooseOffer(
  run: InitRun,
  existing: ExistingConfig | undefined,
): Promise<boolean | undefined | Cancelled> {
  const { skills = existing?.config.skills, offerPlugin } = run.flags;
  if (skills !== 'plugin') {
    if (offerPlugin !== true) return undefined;
    const problem = 'needs the skills from the plugin';
    throw new UsageError({ file: '--offer-plugin', location: '', problem, hint: 'add --skills plugin' });
  }
  if (offerPlugin !== undefined || !isOpen(run, existing)) return offerPlugin;
  return (await run.asking.prompter.confirm(question(run.brand), false)) ?? CANCELLED;
}
