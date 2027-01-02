import { getNodeValue } from 'jsonc-parser';
import type { Brand } from './brand.js';
import { isRecord, lenientRoot } from './json.js';
import { MARKETPLACES } from './json-keys.js';
import { pluginRepository } from './skill-delivery.js';

/** Another name of the key since Claude Code 2.1.232, which it ignores in a file that has both. */
const MARKETPLACES_ALIAS = 'additionalMarketplaces';

const valueIn = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

function isOwnSource(marketplace: unknown, brand: Brand): boolean {
  const source = valueIn(marketplace, 'source');
  if (!isRecord(source) || Object.keys(source).length !== 2) return false;
  return source.source === 'github' && source.repo === pluginRepository(brand);
}

/** Whether a settings file, by its text, names another source under the name of the kit's marketplace. */
export function namesForeignSource(text: string | undefined, brand: Brand): boolean {
  const root = lenientRoot(text);
  // Of a key written twice this keeps the last, as Claude Code does.
  const settings: unknown = root && getNodeValue(root);
  const marketplaces = valueIn(settings, MARKETPLACES) ?? valueIn(settings, MARKETPLACES_ALIAS);
  const marketplace = valueIn(marketplaces, brand.marketplaceName);
  return marketplace !== undefined && !isOwnSource(marketplace, brand);
}
