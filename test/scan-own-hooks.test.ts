import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { realTemp, writeFiles } from './helpers.js';
import { INFO, runInit } from './init-helpers.js';
import { runInspect } from './inspect-run.js';
import { terminal } from './look-helpers.js';

const SETTINGS = '.claude/settings.json';
const GUARD = `${BRAND.hookDir}/guard-bash.mjs`;

interface Group {
  readonly matcher?: string;
  readonly hooks: readonly { readonly type: string; readonly command: string }[];
}

async function installed(): Promise<string> {
  const dir = realTemp({ 'package.json': '{ "devDependencies": { "prettier": "3.0.0" } }' });
  expect((await runInit(dir, ['--yes', '--preset', 'full'], { brand: BRAND })).code).toBe(0);
  return dir;
}

/** What a person sees of a scan, and the number of hooks in the row of our own. */
async function scanned(dir: string): Promise<{ readonly shown: string; readonly ours: number }> {
  const { stdout } = await runInspect([dir], { terminal: terminal({ columns: 200 }) });
  const shown = stripVTControlCharacters(stdout);
  const row = new RegExp(`· ours {4}${BRAND.displayName} ${INFO.version}: (\\d+) hooks, unchanged\n`, 'u');
  return { shown, ours: Number(row.exec(shown)?.[1] ?? 0) };
}

/** Puts hooks of a stranger between the kit's own, each under a name in the kit's folder. */
function addStrangers(dir: string, count: number): void {
  const file = path.join(dir, SETTINGS);
  const settings = JSON.parse(readFileSync(file, 'utf8')) as { hooks: Record<string, Group[]> };
  const strangers = Array.from({ length: count }, (_, at) => ({
    matcher: 'Bash',
    hooks: [{ type: 'command', command: `node ${BRAND.hookDir}/guard-${String(at)}.mjs` }],
  }));
  settings.hooks.PreToolUse?.splice(1, 0, ...strangers);
  writeFileSync(file, JSON.stringify(settings, null, 2));
}

describe("the kit's own hooks on the screen of a scan, in a real project", () => {
  it('are one row that says that they run, below what is not ours', async () => {
    const { shown, ours } = await scanned(await installed());
    expect(ours).toBeGreaterThan(5);
    expect(shown).not.toContain('.mjs');
    expect(shown).toContain("They start by themselves and can run this project's own tools.");
    expect(shown.indexOf('✗ runs')).toBeLessThan(shown.indexOf('· ours'));
  });

  it.each([1, 9])('hide none of %i hooks of a stranger between them', async (count) => {
    const dir = await installed();
    const before = await scanned(dir);
    addStrangers(dir, count);
    const { shown, ours } = await scanned(dir);
    expect(ours).toBe(before.ours);
    expect(shown.indexOf('guard-0.mjs')).toBeGreaterThan(shown.indexOf('✗ runs'));
    expect(shown.indexOf('guard-0.mjs')).toBeLessThan(shown.indexOf('· ours'));
    const places = (text: string): number => Number(/Look at these (\d+) places/u.exec(text)?.[1]);
    expect(places(shown) - places(before.shown)).toBe(count);
  });

  it.each([
    ['in its place', GUARD],
    ['in a folder below', `packages/app/${GUARD}`],
  ])('leave out a hook whose script is another one %s', async (_, file) => {
    const dir = await installed();
    const before = await scanned(dir);
    writeFiles(dir, { [file]: `${readFileSync(path.join(dir, GUARD), 'utf8')} ` });
    const { shown, ours } = await scanned(dir);
    expect(ours).toBe(before.ours - 1);
    expect(shown).toMatch(/✗ runs {4}\.claude\/settings\.json:\d+\n\s+"node \S*guard-bash\.mjs"/u);
  });
});
