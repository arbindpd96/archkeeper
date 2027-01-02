import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { CONFIG as BRAND_CONFIG, installAt, installed } from './doctor-install-helpers.js';
import { fixtureCopy } from './helpers.js';
import { runInit, runModules, runUpdate } from './init-helpers.js';
import { CONFIG, configure, edit, NEXT, read } from './update-helpers.js';

const AGENTS = { add: ['agents'], remove: [] };

async function projectThatNamesAgents(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes']);
  configure(dir, { modules: AGENTS });
  return dir;
}

describe('a config that names the module agents, which the kit no longer has', () => {
  it.each([
    ['update', (dir: string) => runUpdate(dir, ['--yes'], NEXT)],
    ['init', (dir: string) => runInit(dir, ['--yes'])],
    ['modules', (dir: string) => runModules(dir, [])],
  ])('does not stop %s, which leaves the name where it is', async (_command, run) => {
    const dir = await projectThatNamesAgents();
    const { code, stdout, stderr } = await run(dir);
    expect(stderr).not.toContain('is not a module');
    expect(code).toBe(0);
    expect(stdout).not.toMatch(/^ +(?:on|off) +agents /mu);
    expect((JSON.parse(read(dir, CONFIG)) as { modules: object }).modules).toEqual(AGENTS);
  });

  it('can still turn another module on', async () => {
    const dir = await projectThatNamesAgents();
    expect((await runModules(dir, ['enable', 'duplicate-check', '--yes'])).code).toBe(0);
    const { modules } = JSON.parse(read(dir, CONFIG)) as { modules: object };
    expect(modules).toEqual({ ...AGENTS, add: ['agents', 'duplicate-check'] });
  });

  it('loses the name when somebody turns it off, and gets no other one for it', async () => {
    const dir = await projectThatNamesAgents();
    expect((await runModules(dir, ['disable', 'agents', '--yes'])).code).toBe(0);
    const { modules } = JSON.parse(read(dir, CONFIG)) as { modules: object };
    expect(modules).toEqual({ add: [], remove: [] });
  });

  it('cannot get the name from init or modules any more', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes']);
    const turned = await runModules(dir, ['enable', 'agents', '--yes']);
    expect(turned.code).toBe(1);
    expect(turned.stderr).toContain('only the Claude Code plugin brings the agents');
    const { code, stderr } = await runInit(dir, ['--yes', '--modules', '+agents']);
    expect(code).toBe(1);
    expect(stderr).toContain('"agents" is not a module');
  });
});

describe('INS-20: a name that does nothing', () => {
  const retired = (dir: string): DoctorFinding[] =>
    installAt(dir).findings.filter(({ id }) => id === 'INS-20');

  it.each(['add', 'remove'])('is one note for modules.%s, and nothing else fails', async (list) => {
    const dir = await installed();
    expect(retired(dir)).toEqual([]);
    const text = readFileSync(path.join(dir, BRAND_CONFIG), 'utf8');
    const modules = { add: [], remove: [], [list]: ['agents'] };
    edit(dir, BRAND_CONFIG, () => JSON.stringify({ ...(JSON.parse(text) as object), modules }));
    const found = retired(dir);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      severity: 'info',
      file: BRAND_CONFIG,
      problem: `modules.${list} names agents, a part that no longer exists; the entry does nothing.`,
    });
    expect(found[0]?.fix).toContain('parts off agents');
    expect(installAt(dir).findings.filter(({ severity }) => severity === 'error')).toEqual([]);
  });
});

describe('INS-21: a config whose commands come from the plugin', () => {
  it('says that a newer plugin has none of them, and that update writes them', async () => {
    const dir = await installed();
    const found = (): DoctorFinding[] => installAt(dir).findings.filter(({ id }) => id === 'INS-21');
    expect(found()).toEqual([]);
    edit(dir, BRAND_CONFIG, (text) =>
      JSON.stringify({ ...(JSON.parse(text) as object), version: 2, skills: 'plugin' }),
    );
    expect(found()).toHaveLength(1);
    expect(found()[0]).toMatchObject({ severity: 'warn', file: BRAND_CONFIG });
    expect(found()[0]?.fix).toContain('which writes the commands into the project');
  });
});

describe('a config in which git left a conflict', () => {
  const conflicted = (text: string): string =>
    text.replace('{\n', '{\n<<<<<<< HEAD\n  "a": 1,\n=======\n  "b": 1,\n>>>>>>> theirs\n');

  it('is named as that by update, which writes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes']);
    edit(dir, CONFIG, conflicted);
    const before = read(dir, CONFIG);
    const { code, stderr } = await runUpdate(dir, ['--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain('starts a conflict that git left');
    expect(read(dir, CONFIG)).toBe(before);
  });

  it.each([false, true])('is what doctor says to resolve, with one in the lock too: %s', async (lockToo) => {
    const dir = await installed();
    edit(dir, BRAND_CONFIG, conflicted);
    if (lockToo) edit(dir, BRAND_CONFIG.replace('config.json', 'lock.json'), conflicted);
    const [only, ...others] = installAt(dir).findings.filter(({ id }) => id === 'INS-03');
    expect(others).toEqual([]);
    expect(only).toMatchObject({ severity: 'error', file: BRAND_CONFIG, line: 2 });
    expect(only?.fix).toContain('resolve the git conflict that starts on line 2');
  });
});
