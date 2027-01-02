import { appendFileSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { kitSkillsOf } from '../src/core/inspect/kit-files.js';
import { canSymlink, realTemp, writeFiles } from './helpers.js';
import { INFO, KIT, runInit } from './init-helpers.js';
import { reportOf, runInspect } from './inspect-run.js';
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

interface Scanned {
  readonly shown: string;
  /** How many hooks, and commands from skills, the row of our own names. */
  readonly ours: number;
  readonly skills: number;
}

/** What a person sees of a scan. */
async function scanned(dir: string): Promise<Scanned> {
  const { stdout } = await runInspect([dir], { terminal: terminal({ columns: 200 }) });
  const shown = stripVTControlCharacters(stdout);
  const row = new RegExp(
    `· ours {4}${BRAND.displayName} ${INFO.version}: (?:(\\d+) hooks)?(?: and )?(?:(\\d+) commands?)?, unchanged\n`,
    'u',
  );
  const [, hooks = 0, skills = 0] = row.exec(shown) ?? [];
  return { shown, ours: Number(hooks), skills: Number(skills) };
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
    expect(shown).toContain("Hooks start by themselves and can run this project's own tools.");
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
    const places = (text: string): number =>
      text.includes('Look at this place ') ? 1 : Number(/Look at these (\d+) /u.exec(text)?.[1]);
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

describe("the kit's own skill on the screen of a scan", () => {
  const MAP = '.claude/skills/map/SKILL.md';
  const ALLOWS = '"Read, Grep, Glob, Bash(git ls-files)"';
  const textOf = (dir: string): string => readFileSync(path.join(dir, MAP), 'utf8');

  // The row names no tool, so a new skill here or another line needs a new answer on its security first (ADR-0020, R7).
  it('is this one alone, with this very line', () => {
    const skills = [...kitSkillsOf(KIT.modules.values(), BRAND)];
    const lines = skills.map(([file, { bytes }]) => [file, /^allowed-tools:.*$/mu.exec(bytes)?.[0]]);
    expect(lines).toEqual([[MAP, 'allowed-tools: Read, Grep, Glob, Bash(git ls-files)']]);
  });

  it('stands in the same row, which says that it allows something', async () => {
    const { shown, skills } = await scanned(await installed());
    expect(skills).toBe(1);
    expect(shown).not.toContain(ALLOWS);
    expect(shown.replace(/\s+/gu, ' ')).toContain('A command lets Claude use some tools without asking.');
  });

  it.each<[string, (dir: string) => void]>([
    [
      'with one more space',
      (dir) => {
        appendFileSync(path.join(dir, MAP), ' ');
      },
    ],
    [
      'behind a link',
      (dir) => {
        renameSync(path.join(dir, MAP), path.join(dir, 'real.md'));
        symlinkSync(path.join(dir, 'real.md'), path.join(dir, MAP));
      },
    ],
    [
      'under another name',
      (dir) => {
        renameSync(path.join(dir, '.claude/skills/map'), path.join(dir, '.claude/skills/update-map'));
      },
    ],
    [
      'where the settings choose the programs',
      (dir) => {
        writeFiles(dir, { '.claude/settings.local.json': '{"env":{"PATH":"./bin"}}' });
      },
    ],
  ])('has a row of its own %s', async (name, change) => {
    if (name === 'behind a link' && !canSymlink()) return;
    const dir = await installed();
    change(dir);
    expect((await scanned(dir)).skills).toBe(0);
    const { findings } = await reportOf(dir);
    expect(findings.filter(({ id }) => id === 'allowed-tools')).toMatchObject([{ kit: false }]);
  });

  it('hides no other copy and no plugin in its folder', async () => {
    const dir = await installed();
    writeFiles(dir, {
      [`packages/app/${MAP}`]: textOf(dir).replace('Read, Grep', 'Bash(curl *), Read, Grep'),
      '.claude/skills/map/.claude-plugin/plugin.json': '{}',
    });
    const { shown, skills } = await scanned(dir);
    expect(skills).toBe(1);
    expect(shown).toContain('Bash(curl *)');
    expect(shown).toContain('✗ runs    .claude/skills/map/.claude-plugin/plugin.json');
  });
});
