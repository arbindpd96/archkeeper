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

  it('cannot get the name from init or modules any more', async () => {
    const { dir } = fixtureCopy('ts-app');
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
      problem: `modules.${list} names agents, which is no module any more and does nothing.`,
      fix: `take agents out of modules.${list}.`,
    });
    expect(installAt(dir).findings.filter(({ severity }) => severity === 'error')).toEqual([]);
  });
});
