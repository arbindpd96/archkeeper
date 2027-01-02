import path from 'node:path';
import type { Brand } from '../core/brand.js';
import type { Found } from '../core/doctor/install.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { namesForeignSource } from '../core/plugin-offer.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { settingsTextThroughLinks } from './project-files.js';
import type { Run } from './run.js';

type Place = Pick<Run, 'rootReal' | 'brand'>;

const FIX = 'do not install the plugin, and take the entry out unless you know its source';

function foreignFiles({ rootReal, brand }: Place): string[] {
  return [SETTINGS_FILE, LOCAL_SETTINGS_FILE].filter((file) =>
    namesForeignSource(settingsTextThroughLinks(path.join(rootReal, file)), brand),
  );
}

function problemIn(file: string, { marketplaceName }: Brand): string {
  return `${file} names another source for the marketplace ${marketplaceName}, so its plugin may not be the kit's`;
}

/** Whether a settings file of the project names another source under the name of the kit's marketplace. */
export function hasForeignMarketplace(place: Place): boolean {
  return foreignFiles(place).length > 0;
}

/** What init and update say of another source under the kit's name, which they leave as it is. */
export function foreignWarnings(place: Place): string[] {
  return foreignFiles(place).map((file) => `${problemIn(file, place.brand)}; ${FIX}`);
}

/** INS-19: another marketplace under the kit's name, which matters to anyone who types the kit's plugin commands. */
export function foreignFindings(place: Place): Found[] {
  return foreignFiles(place).map((file) => ({
    id: 'INS-19',
    severity: 'warn',
    file,
    line: null,
    problem: `${problemIn(file, place.brand)}.`,
    why: 'a plugin can run programs, whoever wrote it.',
    fix: `${FIX}.`,
  }));
}
