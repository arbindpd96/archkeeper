import path from 'node:path';
import type { ProjectConfig } from '../core/config-schema.js';
import type { Found } from '../core/doctor/install.js';
import { UsageError } from '../core/errors.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import {
  clashWords,
  isBlocking,
  type OfferClash,
  offerClashes,
  offersPlugin,
  withOffer,
} from '../core/plugin-offer.js';
import type { RenderTree } from '../core/render-tree.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import type { ExistingConfig } from './init-config.js';
import type { InitRun } from './init-run.js';
import { settingsTextThroughLinks } from './project-files.js';

type Place = Pick<InitRun, 'rootReal' | 'brand'>;

const QUESTION =
  'Offer the plugin to everyone who works on this project? Once a person trusts the folder, not before, ' +
  'Claude Code adds its marketplace for them, and they install the plugin with one command.';

function clashesIn({ rootReal, brand }: Place): OfferClash[] {
  return [SETTINGS_FILE, LOCAL_SETTINGS_FILE].flatMap((file) =>
    offerClashes(file, settingsTextThroughLinks(path.join(rootReal, ...file.split('/'))), brand),
  );
}

/** Whether a settings file of the project names another source under the name of the kit's marketplace. */
export function hasForeignMarketplace(place: Place): boolean {
  return clashesIn(place).some(({ kind }) => kind === 'foreign');
}

// Another source under the kit's name matters to anyone who types the kit's commands, the rest only with the offer.
function clashesFor(place: Place, config: ProjectConfig): OfferClash[] {
  return clashesIn(place).filter(({ kind }) => kind === 'foreign' || offersPlugin(config));
}

/** What init and update say of settings that stand against the plugin, and leave as they are. */
export function offerWarnings(place: Place, config: ProjectConfig): string[] {
  return clashesFor(place, config).map((clash) => clashWords(clash, place.brand).join('; '));
}

/** INS-19: settings that stand against the plugin: another marketplace under the kit's name, or an offer that is off. */
export function offerFindings(place: Place, config: ProjectConfig): Found[] {
  return clashesFor(place, config).map((clash) => {
    const [problem, fix] = clashWords(clash, place.brand);
    return {
      id: 'INS-19',
      severity: clash.kind === 'foreign' ? 'warn' : 'info',
      file: clash.file,
      line: null,
      problem: `${problem}.`,
      why: 'a plugin can hold skills, agents, hooks and servers, and its name does not say who wrote it.',
      fix: `${fix}.`,
    };
  });
}

/** The tree with the offer where the config makes it and nothing in the project's settings stands against it. */
export function offeredTree(place: Place, tree: RenderTree, config: ProjectConfig): RenderTree {
  if (!offersPlugin(config) || clashesIn(place).some(isBlocking)) return tree;
  return withOffer(tree, place.brand);
}

function needsPlugin(): UsageError {
  return new UsageError({
    file: '--offer-plugin',
    location: '',
    problem: 'offers the plugin, and this project has the skills in its files',
    hint: 'add --skills plugin, or leave --offer-plugin out',
  });
}

// One question, unless the config has its answer, or what is in the settings would keep the offer out anyway.
function isOpen(run: InitRun, existing: ExistingConfig | undefined): boolean {
  if (!run.asking.interactive || existing?.config.offerPlugin !== undefined) return false;
  return !clashesIn(run).some(isBlocking);
}

/**
 * Whether to offer the plugin to everyone who works on the project: `--offer-plugin` or `--no-offer-plugin`, else, on
 * a terminal, one question that defaults to no and is not asked again once the config has an answer. Undefined leaves
 * the config as it is, as `--yes` alone does; null when the user cancels the question.
 */
export async function chooseOffer(
  run: InitRun,
  existing: ExistingConfig | undefined,
): Promise<boolean | undefined | null> {
  const { skills = existing?.config.skills, offerPlugin } = run.flags;
  if (skills !== 'plugin' && offerPlugin === true) throw needsPlugin();
  if (skills !== 'plugin') return undefined;
  if (offerPlugin !== undefined || !isOpen(run, existing)) return offerPlugin;
  return (await run.asking.prompter.confirm(QUESTION, false)) ?? null;
}
