import { existsSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { lockedModules } from '../src/hooks/runtime/turn/parts.js';
import { edit, read } from './helpers.js';
import { initialisedProject, type InitRan, runInit, runModules, runUpdate } from './init-helpers.js';
import { OWN_STOP_HOOKS, SETTINGS } from './update-helpers.js';

const PARTS = { 'stop-check': 'stop-check', proof: 'proof-stop', 'feature-memory': 'memory-stop' } as const;
type Part = keyof typeof PARTS;
const EACH = Object.keys(PARTS) as Part[];
const REAL = { brand: BRAND };
const RESTORE = ['--yes', '--restore', SETTINGS];

const scriptOf = (part: Part): string => `${BRAND.hookDir}/${PARTS[part]}.mjs`;

/** The parts that the turn hook speaks for in a project, as it reads them itself. */
const spokenFor = (dir: string): string[] => EACH.filter((part) => lockedModules(dir)?.includes(part));

const without = (part: Part): Part[] => EACH.filter((one) => one !== part);

/** How often the settings name a part's own hook. */
const registrations = (dir: string, part: Part): number =>
  read(dir, SETTINGS).split(scriptOf(part)).length - 1;

/** A project set up by the kit whose three parts had a Stop hook each. */
function oldProject(): Promise<string> {
  return initialisedProject({ ...REAL, args: ['--preset', 'full'], catalog: OWN_STOP_HOOKS });
}

interface Group {
  hooks: { timeout?: number; args?: string[] }[];
}

/** Changes the group that runs a part's own hook, or takes it out where `change` returns nothing. */
function changeGroup(dir: string, part: Part, change: (group: Group) => Group | undefined): void {
  edit(dir, SETTINGS, (text) => {
    const settings = JSON.parse(text) as { hooks: { Stop: Group[] } };
    const isOurs = (group: Group): boolean => JSON.stringify(group).includes(scriptOf(part));
    const stops = settings.hooks.Stop.flatMap((group) => (isOurs(group) ? (change(group) ?? []) : [group]));
    return `${JSON.stringify({ ...settings, hooks: { ...settings.hooks, Stop: stops } }, null, 2)}\n`;
  });
}

const takeOut = (dir: string, part: Part): void => {
  changeGroup(dir, part, () => undefined);
};

const slower = (dir: string, part: Part): void => {
  changeGroup(dir, part, (group) => ({ hooks: group.hooks.map((hook) => ({ ...hook, timeout: 77 })) }));
};

const ownLine = (dir: string, part: Part): void => {
  edit(dir, scriptOf(part), (text) => `${text}// my line\n`);
};

async function updated(dir: string, args: readonly string[] = ['--yes']): Promise<InitRan> {
  const ran = await runUpdate(dir, args, REAL);
  expect(ran.code, ran.stderr).toBe(0);
  return ran;
}

const turned = (dir: string, word: 'on' | 'off', part: Part): Promise<InitRan> =>
  runModules(dir, [word, part, '--yes'], REAL);

/** What the lock says the user took out, one text each. */
function removals(dir: string): string[] {
  const { removed } = JSON.parse(read(dir, `${BRAND.stateDir}/lock.json`)) as { removed: object[] };
  return removed.map((removal) => JSON.stringify(removal));
}

it.each([
  ['a script', {}],
  ['a person', { interactive: true, columns: 100 }],
])('announces no part to %s that nobody can turn off', async (_who, terminal) => {
  const newer = { ...REAL, ...terminal, version: '1.1.0' };
  const { code, stdout } = await runUpdate(await oldProject(), ['--dry-run', '--verbose'], newer);
  expect(code).toBe(0);
  expect(stdout).toContain('/turn-checks.mjs');
  expect(stdout).not.toMatch(/New with this update|New part|^ +turn|Parts .*\bturn,/m);
});

describe('the old hooks on the screen of an update', () => {
  const PERSON = { ...REAL, interactive: true, columns: 100 };
  const shown = async (dir: string, ...flags: string[]): Promise<string> =>
    (await runUpdate(dir, ['--dry-run', ...flags], PERSON)).stdout;

  it('are replaced and not gone, and every file says by what', async () => {
    const dir = await oldProject();
    const short = await shown(dir);
    expect(short).toMatch(/^ +Replaced +3 of our hooks, by one that does the work of all 3$/m);
    expect(short).toMatch(/^ +Yours +your own lines stay as they are$/m);
    expect(short).not.toMatch(/^ +Gone/m);
    const every = await shown(dir, '--verbose');
    expect(every.match(/^ +Replaced +\S+\.mjs: now in turn-checks\.mjs$/gm)).toHaveLength(3);
  });

  it('are fewer where a part is off or its user took the hook out, and then no row speaks for all', async () => {
    const dir = await oldProject();
    takeOut(dir, 'proof');
    const short = await shown(dir);
    expect(short).toMatch(/^ +Replaced +2 of our hooks, by one that does the work of both$/m);
    expect(short).toMatch(/^ +Gone +1 file /m);
    expect(short).not.toMatch(/^ +Yours/m);
    expect(short).toContain(`npx ${BRAND.npmName} parts on proof`);
  });
});

describe('a part whose own Stop hook its user took out', () => {
  it.each(EACH)('stays quiet after the update, which names the way back: %s', async (part) => {
    const dir = await oldProject();
    takeOut(dir, part);
    const { stdout } = await updated(dir);

    expect(spokenFor(dir)).toEqual(without(part));
    expect(stdout).toContain(`${part}: you took out its hook`);
    expect(stdout).toContain(`parts on ${part} brings it back`);
    expect((await runUpdate(dir, ['--check'], REAL)).code).toBe(0);

    await updated(dir, RESTORE);
    expect(spokenFor(dir)).toEqual(EACH);
    expect((await updated(dir)).stdout).not.toContain('you took out its hook');
  });

  it('stays quiet when an update of the old kit recorded it', async () => {
    const dir = await oldProject();
    takeOut(dir, 'proof');
    await runUpdate(dir, ['--yes'], { ...REAL, catalog: OWN_STOP_HOOKS });
    await updated(dir);
    expect(spokenFor(dir)).toEqual(without('proof'));
  });

  it.each([
    ['before the update', false],
    ['and an update of the old kit recorded it', true],
  ])('stays quiet when the file was deleted %s', async (_, recorded) => {
    const dir = await oldProject();
    unlinkSync(path.join(dir, scriptOf('stop-check')));
    if (recorded) await runUpdate(dir, ['--yes'], { ...REAL, catalog: OWN_STOP_HOOKS });
    await updated(dir);
    expect(spokenFor(dir)).toEqual(without('stop-check'));
    await updated(dir, RESTORE);
    expect(spokenFor(dir)).toEqual(EACH);
  });

  it.each([
    ['off and on again', true, false],
    ['off and on again after an update recorded it', true, true],
    ['on, though it was not off', false, true],
    ['on by the first run of the new kit', false, false],
  ])('speaks again when its user turned it %s', async (_, isOffFirst, isRecorded) => {
    const dir = await oldProject();
    takeOut(dir, 'proof');
    if (isRecorded) await updated(dir);
    if (isOffFirst) expect((await turned(dir, 'off', 'proof')).code).toBe(0);
    const { code, stdout } = await turned(dir, 'on', 'proof');
    expect(code).toBe(0);
    expect(stdout).not.toContain('you took out its hook');
    expect(spokenFor(dir)).toEqual(EACH);
  });

  it('comes back alone: every other removal stays', async () => {
    const dir = await oldProject();
    const denied = '"Bash(git push --force:*)",';
    expect(read(dir, SETTINGS)).toContain(denied);
    edit(dir, SETTINGS, (text) => text.replace(denied, ''));
    unlinkSync(path.join(dir, '.claude/skills/why/SKILL.md'));
    takeOut(dir, 'proof');
    takeOut(dir, 'stop-check');
    await updated(dir);
    const before = removals(dir);
    expect(before).toHaveLength(4);

    await turned(dir, 'on', 'proof');
    expect(spokenFor(dir)).toEqual(without('stop-check'));
    expect(removals(dir)).toEqual(before.filter((removal) => !removal.includes('proof-stop')));
    expect(read(dir, SETTINGS)).not.toContain(denied);
    expect(existsSync(path.join(dir, '.claude/skills/why/SKILL.md'))).toBe(false);
  });

  it('stays quiet when the other parts are turned on, and while its own changed hook stands', async () => {
    const dir = await oldProject();
    takeOut(dir, 'proof');
    slower(dir, 'stop-check');
    await updated(dir);
    await turned(dir, 'on', 'feature-memory');
    await turned(dir, 'on', 'stop-check');
    expect(spokenFor(dir)).toEqual(['feature-memory']);
    expect(registrations(dir, 'stop-check')).toBe(1);
  });
});

describe('a part whose own Stop hook still stands', () => {
  it('speaks once after setup without update, and then through the one hook', async () => {
    const dir = await oldProject();
    expect((await runInit(dir, ['--yes'], REAL)).code).toBe(0);
    expect(EACH.map((part) => registrations(dir, part))).toEqual([1, 1, 1]);
    expect(read(dir, SETTINGS)).toContain('/turn-checks.mjs');
    expect(spokenFor(dir)).toEqual([]);

    await updated(dir);
    expect(EACH.map((part) => registrations(dir, part))).toEqual([0, 0, 0]);
    expect(spokenFor(dir)).toEqual(EACH);
  });

  it.each([
    ...EACH.map((part) => ['entry', part, slower] as const),
    ...EACH.map((part) => ['script', part, ownLine] as const),
  ])('speaks alone where its user changed the %s, until the entry is gone: %s', async (_, part, change) => {
    const dir = await oldProject();
    change(dir, part);
    const { stdout } = await updated(dir);
    expect(registrations(dir, part)).toBe(1);
    expect(spokenFor(dir)).toEqual(without(part));
    expect(stdout).toContain(`${part}: its old hook in ${SETTINGS} goes on alone`);

    await runUpdate(dir, RESTORE, REAL);
    expect(spokenFor(dir)).toEqual(without(part));
    expect(existsSync(path.join(dir, scriptOf(part)))).toBe(true);
    expect((await runUpdate(dir, ['--check'], REAL)).code).toBe(0);

    takeOut(dir, part);
    expect((await turned(dir, 'on', part)).code).toBe(0);
    expect(spokenFor(dir)).toEqual(EACH);
  });

  it('goes with its part when that is turned off, though its user changed the script', async () => {
    const dir = await oldProject();
    ownLine(dir, 'proof');
    expect((await turned(dir, 'off', 'proof')).code).toBe(0);
    expect(registrations(dir, 'proof')).toBe(0);
  });
});
