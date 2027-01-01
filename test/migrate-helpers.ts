import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseTree } from 'jsonc-parser';
import type { FormatStep } from '../src/core/migrate/chain.js';
import { REPO_ROOT } from './helpers.js';

/** The config and the lock one kit release wrote for one setup. */
export interface WrittenFormats {
  readonly release: string;
  readonly setup: string;
  readonly config: string;
  readonly lock: string;
}

const FORMATS = path.join(REPO_ROOT, 'test/fixtures/formats');

/**
 * What a real build of each release wrote, from `test/fixtures/formats/<release>/<setup>/`.
 * docs/features/v0.2-m1-migrate/MEMORY.md says how the files were made.
 */
export const WRITTEN: readonly WrittenFormats[] = readdirSync(FORMATS).flatMap((release) =>
  readdirSync(path.join(FORMATS, release)).map((setup) => {
    const text = (file: string): string => readFileSync(path.join(FORMATS, release, setup, file), 'utf8');
    return { release, setup, config: text('config.json'), lock: text('lock.json') };
  }),
);

/** A step that gives a top-level key another name where it stands, and leaves every other byte. */
export function renamedKey(from: string, to: string): FormatStep {
  return (text) => {
    const key = parseTree(text)?.children?.find((property) => property.children?.[0]?.value === from)
      ?.children?.[0];
    if (key === undefined) return text;
    return text.slice(0, key.offset) + JSON.stringify(to) + text.slice(key.offset + key.length);
  };
}
