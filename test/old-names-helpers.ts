import { expect } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { FORMER_SLASH } from '../src/core/slash-names.js';
import { fixtureCopy } from './helpers.js';
import { runInit } from './init-helpers.js';
import { kitWith } from './update-helpers.js';

/** Where the kit keeps the skill of a command for Claude Code. */
export const skillOf = (name: string): string => `.claude/skills/${name}/SKILL.md`;

function formerText(text: string): string {
  const named = [...FORMER_SLASH].reduce((all, [old, now]) => all.replaceAll(`{{slash.${now}}}`, old), text);
  return named.replace(/ {2}"retired": \[[^\]]*\],\n/, '');
}

/** The kit as it was before 0.4.0, with the old names and nothing retired. */
export const OLD_KIT = kitWith(
  Object.fromEntries(
    [
      'feature-memory/module.json',
      'feature-memory/files/skill-start.md',
      'feature-memory/files/skill-save.md',
      'knowledge/module.json',
      'knowledge/files/skill-decide.md',
      'architecture-map/module.json',
      'architecture-map/files/skill-map.md',
      'doctor-fix/module.json',
      'doctor-fix/files/skill-fix.md',
    ].map((file) => [`modules/${file}`, formerText]),
  ),
);

/** A project that an earlier version set up, with the commands under their old names. */
export async function projectWithOldNames(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  const old = { brand: BRAND, catalog: OLD_KIT, version: '0.3.1' } as const;
  expect((await runInit(dir, ['--yes'], old)).code).toBe(0);
  return dir;
}
