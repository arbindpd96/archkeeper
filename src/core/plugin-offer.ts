import { getNodeValue } from 'jsonc-parser';
import type { Brand } from './brand.js';
import type { ProjectConfig } from './config-schema.js';
import { isRecord, lenientRoot } from './json.js';
import { MARKETPLACES, offerKeys, PLUGINS } from './json-keys.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { toJson } from './render-json.js';
import type { RenderTree } from './render-tree.js';
import { pluginRepository, skillsPluginId } from './skill-delivery.js';

const OFFER = 'plugin-offer';
/** Another name of the key since Claude Code 2.1.232, which it ignores in a file that has both. */
const MARKETPLACES_ALIAS = 'additionalMarketplaces';

/** What in a settings file stands against the offer: another source under the kit's name, the plugin off, or the alias. */
export interface OfferClash {
  readonly file: string;
  /** Whether another source has the kit's name, which matters to anyone who types the kit's commands. */
  readonly isForeign: boolean;
  /** What it means, and what to do about it, as init, update and doctor word it. */
  readonly problem: string;
  readonly fix: string;
}

/** Whether the config offers the plugin to everyone who works on the project; never while the skills are local. */
export function offersPlugin({ skills, offerPlugin }: ProjectConfig): boolean {
  return skills === 'plugin' && offerPlugin === true;
}

/** The tree with the offer in `.claude/settings.json`: the kit's marketplace on GitHub, and its plugin switched on. */
export function withOffer(tree: RenderTree, brand: Brand): RenderTree {
  const content = toJson({
    [MARKETPLACES]: {
      [brand.marketplaceName]: { source: { source: 'github', repo: pluginRepository(brand) } },
    },
    [PLUGINS]: { [skillsPluginId(brand)]: true },
  });
  const entry = { content, strategy: 'json', module: OFFER, keys: offerKeys(brand) } as const;
  return new Map(tree).set(SETTINGS_FILE, [...(tree.get(SETTINGS_FILE) ?? []), entry]);
}

/** Whether a tree holds the offer. */
export function hasOffer(tree: RenderTree): boolean {
  return tree.get(SETTINGS_FILE)?.some(({ module }) => module === OFFER) === true;
}

const valueIn = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

function isOwnSource(marketplace: unknown, brand: Brand): boolean {
  const source = valueIn(marketplace, 'source');
  if (!isRecord(source) || Object.keys(source).length !== 2) return false;
  return source.source === 'github' && source.repo === pluginRepository(brand);
}

/** What in one settings file, by its text, stands against the offer, the most serious first. */
export function offerClashes(file: string, text: string | undefined, brand: Brand): OfferClash[] {
  const root = lenientRoot(text);
  // Of a key written twice this keeps the last, as Claude Code does.
  const settings: unknown = root && getNodeValue(root);
  const alias = valueIn(settings, MARKETPLACES_ALIAS);
  const marketplaces = valueIn(settings, MARKETPLACES);
  const marketplace = valueIn(marketplaces ?? alias, brand.marketplaceName);
  const plugin = valueIn(valueIn(settings, PLUGINS), skillsPluginId(brand));
  const clashes: OfferClash[] = [];
  const add = (problem: string, fix: string, isForeign = false): number =>
    clashes.push({ file, isForeign, problem: `${file} ${problem}`, fix });
  if (marketplace !== undefined && !isOwnSource(marketplace, brand)) {
    add(
      `names another source for the marketplace ${brand.marketplaceName}, so its plugin may not be the kit's`,
      'do not install the plugin, and take the entry out unless you know its source',
      true,
    );
  }
  if (plugin !== undefined && plugin !== true) {
    add(`switches the plugin ${skillsPluginId(brand)} off`, 'take the entry out if you want it');
  }
  if (alias !== undefined && marketplaces === undefined && file === SETTINGS_FILE) {
    add(
      `has ${MARKETPLACES_ALIAS}, which Claude Code ignores beside the kit's, so there is no offer`,
      `rename that key to ${MARKETPLACES}, then run update`,
    );
  }
  return clashes;
}

/** Whether a clash keeps the offer out of the project; one in a person's own settings counts only for them. */
export function isBlocking({ file }: OfferClash): boolean {
  return file === SETTINGS_FILE;
}
