import { BRAND } from './brand.js';
import type { WayOut } from './errors.js';

/** What a person types for each command in a terminal. Every text takes the word from here, so a new name is one line. */
export const WORDS = {
  setup: 'setup',
  check: 'check',
  fix: 'fix',
  update: 'update',
  parts: 'parts',
  scan: 'scan',
  remove: 'remove',
  design: 'design',
} as const;

/** A command line to copy, such as the one that turns a part on; without a word, the one that opens the start screen. */
export function npxLine(command?: keyof typeof WORDS, ...rest: readonly string[]): string {
  const words = command === undefined ? [] : [WORDS[command]];
  return ['npx', BRAND.npmName, ...words, ...rest].join(' ');
}

/** The command line that opens the newest version, also where npx has an older one in its cache. */
export const NEWEST_LINE = `npx ${BRAND.npmName}@latest`;

/** The way out for a version older than the one that set the project up. */
export const UPGRADE: WayOut = { hint: `to upgrade, run ${NEWEST_LINE}`, run: [NEWEST_LINE] };
