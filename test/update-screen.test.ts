import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Theme } from '../src/cli/look/theme.js';
import type { Waiting } from '../src/cli/update-conflicts.js';
import type { UpdatedFacts, UpdatePlanned, UpdateRun } from '../src/cli/update-run.js';
import { updatePage } from '../src/cli/update-screen.js';
import { updatedPage } from '../src/cli/updated-screen.js';
import { BRAND } from '../src/core/brand.js';
import { HELD } from '../src/core/held-cause.js';
import type { PlanOp } from '../src/core/plan-types.js';
import { RESTART_STEP } from '../src/cli/plan-lines.js';
import { fixtureCopy } from './helpers.js';
import { initialisedProject, KIT, runInit, runModules, runUpdate } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { plainTheme } from './look-helpers.js';
import { project } from './modules-same.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';
import { CONFIG, edit, NEXT, read } from './update-helpers.js';
import { inBlock, onKitLine } from './update-merge-paths.js';

const WHY = '.claude/skills/why/SKILL.md';
const SETTINGS = '.claude/settings.json';
const ONE_HOOK = `${BRAND.hookDir}/turn-checks.mjs`;
const PROOF_HOOK = `${BRAND.hookDir}/proof-stop.mjs`;

interface Parts {
  readonly ops?: readonly PlanOp[];
  readonly writes?: Readonly<Record<string, string | null>>;
  readonly isNew?: readonly string[];
  readonly conflicts?: readonly string[];
  readonly from?: string;
}

const op = (kind: PlanOp['kind'], path: string, reason = '', entry?: string): PlanOp => ({
  kind,
  path,
  reason,
  ...(entry === undefined ? {} : { entry }),
});

function plannedWith({ ops = [], writes = {}, isNew = [], conflicts = [], from = '0.3.2' }: Parts) {
  const plan = {
    ops,
    conflicts,
    writes: new Map(Object.entries(writes)),
    expected: new Map(isNew.map((file) => [file, null])),
    lock: { files: new Map(), blocks: new Map(), json: new Map(), removed: [] },
  };
  const modules = ['base', 'safety', 'proof'];
  return {
    ...{
      plan,
      modules,
      from,
      dropped: [],
      stack: ['ts'],
      profile: { languages: ['typescript'] },
      lockFormat: undefined,
      existing: undefined,
      settings: `"${BRAND.hookDir}/guard-secrets.mjs"`,
      options: new Map(),
    },
    next: { config: { preset: 'medium', skills: 'files', options: {} } },
    previousLock: { modules: ['base', 'safety'] },
    written: Object.keys(writes),
    tree: new Map(),
  } as unknown as UpdatePlanned;
}

const runWith = (flags: UpdateRun['flags'] = {}, version = '0.4.0'): UpdateRun =>
  ({
    ...{
      flags,
      command: 'update',
      brand: BRAND,
      kit: { name: 'kit', version },
      rootReal: '/nowhere',
    },
    session: { catalog: KIT },
  }) as unknown as UpdateRun;

const EVERYDAY: Parts = {
  ops: [
    op('create', '.claude/rules/new.md'),
    op('replaceBlock', 'CLAUDE.md'),
    op('merge', 'AGENTS.md'),
    op('delete', '.claude/rules/old.md'),
    op('conflict', WHY),
    op('sidecar', 'docs/map.md'),
    op('delete', SETTINGS, 'the kit no longer writes it', 'permissions.deny Bash(rm -rf:*)'),
    op('skip', SETTINGS, 'diverged: the user changed it, so it is kept as it is', 'hooks.Stop a.mjs'),
  ],
  writes: {
    '.claude/rules/new.md': 'a',
    'CLAUDE.md': 'a',
    'AGENTS.md': 'a',
    '.claude/rules/old.md': null,
    [WHY]: 'a',
    [SETTINGS]: '{}',
    [`${BRAND.stateDir}/config.json`]: '{}',
    [`${BRAND.stateDir}/lock.json`]: '{}',
  },
  isNew: ['.claude/rules/new.md'],
  conflicts: [WHY],
};

const QUIET: Parts = {
  from: '0.4.0',
  ops: [op('create', ONE_HOOK), op('replaceBlock', 'AGENTS.md'), op('delete', PROOF_HOOK)],
  writes: { [ONE_HOOK]: 'a', 'AGENTS.md': 'a', [PROOF_HOOK]: null, [`${BRAND.stateDir}/lock.json`]: '{}' },
  isNew: [ONE_HOOK],
};

const draw =
  (parts: Parts, flags: UpdateRun['flags'] = {}) =>
  (theme: Theme): string =>
    updatePage(theme, runWith(flags), plannedWith(parts));

const everyKept = (reason: string) =>
  draw({ ops: [op('skip', SETTINGS, reason, 'hooks.Stop a.mjs')] }, { verbose: true });

const NOTHING_WAITS: Waiting = { sidecars: [], conflicts: [], gitConflicts: [], resolveCommand: '/resolve' };
const DONE: UpdatedFacts = {
  changed: true,
  backup: `${BRAND.stateDir}/local/backup/2027-01-02`,
  waiting: NOTHING_WAITS,
  steps: [RESTART_STEP],
  staysOff: [],
};
const WAITS: Waiting = {
  sidecars: ['docs/map.md.new', `${SETTINGS}${BRAND.sidecarSuffix}`],
  conflicts: [WHY, 'AGENTS.md.rej', 'CLAUDE.md'],
  gitConflicts: ['CLAUDE.md'],
  resolveCommand: '/resolve',
};

const end =
  (changed: Partial<UpdatedFacts>) =>
  (theme: Theme): string =>
    updatedPage(theme, { ...DONE, ...changed }, BRAND);

checkScreens({
  'update-plan': draw(EVERYDAY),
  'update-every': draw(EVERYDAY, { verbose: true }),
  'update-kept-several': everyKept(HELD.ambiguous),
  'update-kept-comment': everyKept(HELD.commented),
  'update-nothing': draw({ from: '0.4.0' }),
  'update-news': (theme) => updatePage(theme, runWith({}, '0.5.0'), plannedWith(QUIET)),
  'update-done': end({}),
  'update-done-open-work': end({ openWork: true }),
  'update-same': end({ changed: false, backup: undefined, steps: [] }),
  'update-waits': end({ waiting: WAITS }),
  'update-by-hand': end({
    waiting: { ...NOTHING_WAITS, conflicts: [WHY, 'AGENTS.md.rej'], resolveCommand: undefined },
    steps: ['To use a linter, add it.', RESTART_STEP],
  }),
  'part-on': end({ choice: { ids: ['knowledge'], isOn: true } }),
  'part-off': end({ choice: { ids: ['knowledge'], isOn: false } }),
  'part-off-waits': end({ choice: { ids: ['safety'], isOn: false }, waiting: WAITS }),
  'part-off-safety': end({ choice: { ids: ['safety'], isOn: false } }),
  'part-on-already': end({
    ...{ changed: false, backup: undefined, steps: [] },
    choice: { ids: ['knowledge'], isOn: true },
  }),
  'part-stays-off': end({
    choice: { ids: ['format-on-edit'], isOn: true },
    staysOff: [{ id: 'format-on-edit', reason: 'needs a formatter' }],
  }),
});

const HOSTILE: Parts = {
  ...EVERYDAY,
  from: NASTY,
  ops: [op('conflict', NASTY), op('sidecar', `a${NASTY}`), op('merge', `b${NASTY}`)],
  writes: { [NASTY]: 'a', [`b${NASTY}`]: 'a' },
  conflicts: [`c${NASTY}`],
};
checkHostile({
  update: draw(HOSTILE),
  'update --verbose': draw(HOSTILE, { verbose: true }),
  updated: end({
    waiting: { ...WAITS, sidecars: [NASTY], conflicts: [NASTY], gitConflicts: [NASTY] },
    steps: [NASTY, RESTART_STEP],
    staysOff: [{ id: 'a', reason: NASTY }],
  }),
});

it.each([
  [
    'a file of ours',
    { ...NOTHING_WAITS, sidecars: ['docs/map.md.new'] },
    'once and start Claude Code again:',
  ],
  ['a conflict', { ...NOTHING_WAITS, conflicts: [WHY] }, 'files above, then start Claude Code again.'],
])('speaks of no commit without git while %s waits', (_, waiting, words) => {
  const shown = end({ waiting, noGit: true })(plainTheme(100));
  expect(shown).toContain(words);
  expect(shown).not.toMatch(/commit/iu);
});

it.each([40, 60, 80])('keeps the command of a step in one piece at %i columns', (columns) => {
  const command = `npx ${BRAND.npmName} setup --stop-check`;
  const steps = [RESTART_STEP, `The stop check is off. Turn it on with ${command}.`];
  expect(end({ steps })(plainTheme(columns))).toMatch(new RegExp(`with:\n +${command}\n`, 'u'));
});

const answers = (...given: (string | boolean | undefined)[]) => ({ interactive: true, answers: given });

describe('update at a terminal', () => {
  it('asks once, and writes nothing after a no', async () => {
    const dir = await initialisedProject();
    const before = projectText(dir);
    const ran = await runUpdate(dir, [], { ...NEXT, ...answers('no') });
    expect(ran.asked).toEqual([expect.stringMatching(/^Update these files\?/u)]);
    expect(ran.defaults).toEqual(['yes']);
    expect(ran.stdout).toContain('Stopped. Nothing was written.');
    expect(ran.code).toBe(1);
    expect(projectText(dir)).toBe(before);
  });

  it('updates after a yes, then has nothing to do', async () => {
    const dir = await initialisedProject();
    const ran = await runUpdate(dir, [], { ...NEXT, ...answers('every', 'yes') });
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain(WHY);
    expect(ran.stdout).toMatch(/^ +Found +TypeScript and JavaScript$/mu);
    expect(ran.stdout).toContain('Updated. Everything fits.');
    const again = await runUpdate(dir, [], { ...NEXT, ...answers() });
    expect([again.code, again.asked]).toEqual([0, []]);
    expect(again.stdout).toMatch(/ update {2}1\.1\.0\n\n +\S Up to date\. Nothing was written\.\n$/u);
  });

  it('says which file waits after a conflict, and exits with 2', async () => {
    const dir = await initialisedProject();
    onKitLine(dir);
    const ran = await runUpdate(dir, [], { ...NEXT, ...answers('yes') });
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain('Conflict');
    expect(ran.stdout).toContain('Updated. 1 file waits for your decision.');
  });

  it('names a file that both changed', async () => {
    const dir = await initialisedProject();
    inBlock(dir);
    const ran = await runUpdate(dir, [], { ...NEXT, ...answers('no') });
    expect(ran.stdout).toMatch(/Both +1 file changed by you and by us/u);
  });

  it('names every deny and ask rule that goes', async () => {
    const dir = await project('medium');
    const ran = await runModules(dir, ['off', 'safety'], answers('no'));
    const script = await runModules(dir, ['off', 'safety', '--dry-run', '--json']);
    const rules = [...script.stdout.matchAll(/"entry":"permissions\.(?:deny|ask) ([^"]+)"/gu)];
    const shown = ran.stdout.replaceAll(/\s+/gu, '');
    expect(rules.length).toBeGreaterThan(5);
    for (const [, rule = ''] of rules) expect(shown).toContain(rule.replaceAll(/\s+/gu, ''));
  });

  it('says with --check how many files would change, and how to see them', async () => {
    const dir = await initialisedProject();
    const ran = await runUpdate(dir, ['--check'], { ...NEXT, ...answers() });
    expect(ran.stdout).toMatch(/An update would change \d+ files?\. To see them, run:\n/u);
    expect(ran.stdout).toMatch(/^ +npx \S+ update --dry-run$/mu);
  });

  it.each([['--check'], ['--dry-run']])('keeps its exit code and writes nothing with %s', async (flag) => {
    const dir = await initialisedProject();
    const before = projectText(dir);
    const screen = await runUpdate(dir, [flag], { ...NEXT, ...answers() });
    expect(screen.code).toBe((await runUpdate(dir, [flag], NEXT)).code);
    expect(projectText(dir)).toBe(before);
  });
});

describe('parts on and off at a terminal', () => {
  it('asks about the part by name, and says how it ended', async () => {
    const dir = await project('medium');
    const off = await runModules(dir, ['off', 'knowledge'], answers('yes'));
    expect(off.asked).toEqual([expect.stringMatching(/^Turn knowledge off\?/u)]);
    expect(off.stdout).toContain(` parts  ${path.basename(dir).slice(0, 10)}`);
    expect(off.stdout).toContain('knowledge is off. What you wrote stays.');
    const on = await runModules(dir, ['on', 'knowledge'], answers('yes'));
    expect(on.stdout).toContain('knowledge is on.');
  });

  it('picks No where the plan takes out an ask rule, in parts off and in update', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--permissions', 'strict']);
    const off = await runModules(dir, ['off', 'permissions'], answers('no'));
    expect(off.defaults).toEqual(['no']);
    expect(off.stdout).toContain('No longer needs your yes here:');
    edit(dir, CONFIG, (text) => text.replace('"strict"', '"normal"'));
    const update = await runUpdate(dir, [], answers('no'));
    expect(update.defaults).toEqual(['no']);
    expect(update.stdout.match(/No longer needs your yes here:/gu)).toHaveLength(1);
  });

  it('turns off the guards after one question with No picked, below what that means', async () => {
    const dir = await project('medium');
    const before = read(dir, SETTINGS);
    const ran = await runModules(dir, ['off', 'safety'], answers('no'));
    expect(ran.defaults).toEqual(['no']);
    expect(ran.stdout).toContain('Then nothing stops dangerous commands or leaked passwords here.');
    expect(read(dir, SETTINGS)).toBe(before);
  });
});

it('a script gets the plan it always got', async () => {
  const dir = await initialisedProject();
  edit(dir, WHY, (text) => text);
  const { stdout } = await runUpdate(dir, ['--dry-run'], NEXT);
  expect(stdout).toContain('\nPlan:\n');
  expect(stdout).not.toContain('Changed');
  expect(draw({ from: '0.4.0' })(plainTheme(80))).not.toContain('Plan:');
});
