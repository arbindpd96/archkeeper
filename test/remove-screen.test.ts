import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Theme } from '../src/cli/look/theme.js';
import {
  nothingToRemovePage,
  type RemovedFacts,
  removedPage,
  type RemoveFacts,
  removePage,
} from '../src/cli/remove-screen.js';
import { noticeRows, ruleRows } from '../src/cli/plan-rows.js';
import { BRAND } from '../src/core/brand.js';
import type { PlanOp } from '../src/core/plan-types.js';
import type { Kept } from '../src/core/uninstall-outcome.js';
import { UNINSTALL_REASONS } from '../src/core/uninstall-outcome.js';
import type { UninstallPlan } from '../src/core/uninstall-plan.js';
import { fixtureCopy } from './helpers.js';
import { initialisedProject, runUninstall } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { plainTheme } from './look-helpers.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';
import { edit } from './update-helpers.js';

const exists = (dir: string, file: string): boolean => existsSync(path.join(dir, file));

const WHY = '.claude/skills/why/SKILL.md';
const WRITES = new Map<string, string | null>([
  ['.claude/skills/why/SKILL.md', null],
  ['docs/glossary.md', null],
  ['CLAUDE.md', 'a'],
  ['.claude/settings.json', '{}'],
  ['.gitignore', 'a'],
  ['AGENTS.md', 'a'],
]);
const changed = (file: string, reason: string = UNINSTALL_REASONS.changed): Kept => ({ path: file, reason });
const plan = (kept: readonly Kept[] = [], writes = WRITES): UninstallPlan =>
  ({ ops: [], writes, kept }) as unknown as UninstallPlan;
const rule = (entry: string, file = '.claude/settings.json'): PlanOp => ({
  kind: 'delete',
  path: file,
  entry: `permissions.${entry}`,
  reason: UNINSTALL_REASONS.unchanged,
});

const FACTS: RemoveFacts = {
  root: '/Users/ada/webshop',
  plan: plan(),
  named: ruleRows([rule('deny Bash(rm -rf:*)'), rule('deny Read(**/id_rsa)'), rule('ask Bash(git push:*)')]),
  forcible: 0,
  next: 'asks',
  stays: [],
};
const KEPT: RemoveFacts = {
  ...FACTS,
  plan: plan([changed(WHY), changed('docs/decisions.md', UNINSTALL_REASONS.added)]),
  forcible: 1,
  stays: [
    'Superpowers stays on. To turn it off, run "claude plugin disable a@b --scope project", then commit.',
  ],
};
const DONE: RemovedFacts = {
  plan: plan(),
  backup: `${BRAND.stateDir}/local/backup/2027-01-02`,
  pluginCommand: undefined,
};

const draw =
  (facts: RemoveFacts) =>
  (theme: Theme): string =>
    removePage(theme, facts, BRAND);

checkScreens({
  'remove-plan': draw(FACTS),
  'remove-kept': draw(KEPT),
  'remove-kept-yes': draw({ ...KEPT, next: 'removes' }),
  'remove-every': draw({ ...KEPT, every: [...noticeRows([['removes', 'red', WHY]]), ...FACTS.named] }),
  'remove-nothing': (theme) => nothingToRemovePage(theme, BRAND),
  'remove-done': (theme) => removedPage(theme, DONE),
  'remove-done-kept': (theme) =>
    removedPage(theme, { ...DONE, plan: KEPT.plan, pluginCommand: 'claude plugin uninstall a@b' }),
});
checkHostile({
  remove: draw({
    ...KEPT,
    root: `/tmp/${NASTY.replaceAll('/', '')}`,
    plan: plan([changed(NASTY)], new Map([[NASTY, 'a']])),
    named: ruleRows([rule(`deny ${NASTY}`, NASTY)]),
  }),
});

describe('remove at a terminal', () => {
  it('asks once with No picked, and changes nothing after a no', async () => {
    const dir = await initialisedProject();
    const before = projectText(dir);
    for (const answer of ['no', undefined]) {
      const ran = await runUninstall(dir, [], { interactive: true, answers: [answer] });
      expect(ran.asked).toHaveLength(1);
      expect(ran.defaults).toEqual(['no']);
      expect(ran.stdout).toContain('Stopped. Nothing was removed.');
      expect(ran.code).toBe(1);
    }
    expect(projectText(dir)).toBe(before);
  });

  it('removes after a yes and says where the copies are', async () => {
    const dir = await initialisedProject();
    const ran = await runUninstall(dir, [], { interactive: true, answers: ['yes'] });
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain('Removed. Your project is yours alone again.');
    const [, backup = ''] = /The files as they were: (\S+)/u.exec(ran.stdout) ?? [];
    expect(exists(dir, `${backup}/manifest.json`)).toBe(true);
    expect(exists(dir, WHY)).toBe(false);
  });

  it('names every deny and ask rule that goes', async () => {
    const dir = await initialisedProject();
    const script = await runUninstall(dir, ['--dry-run', '--json']);
    const screen = await runUninstall(dir, [], { interactive: true, columns: 120, answers: ['no'] });
    const rules = [...script.stdout.matchAll(/"entry":"permissions\.(?:deny|ask) ([^"]+)"/gu)];
    const shown = screen.stdout.replaceAll(/\s+/gu, '');
    expect(rules.length).toBeGreaterThan(5);
    for (const [, rule = ''] of rules) expect(shown).toContain(rule.replaceAll(/\s+/gu, ''));
  });

  it('shows every file when asked, then asks again', async () => {
    const dir = await initialisedProject();
    const ran = await runUninstall(dir, [], { interactive: true, answers: ['every', 'no'] });
    expect(ran.asked).toHaveLength(2);
    expect(ran.stdout).toContain(WHY);
    expect(ran.stdout).not.toMatch(/^ *(?:removes|modify|kept|left) /mu);
    expect(ran.stdout).not.toMatch(/[\da-f]{64}/u);
  });

  it('asks nothing in a dry run and does not speak of a question', async () => {
    const dir = await initialisedProject();
    edit(dir, WHY, (text) => `${text}\nAsk Ada.\n`);
    const ran = await runUninstall(dir, ['--dry-run'], { interactive: true });
    expect([ran.code, ran.asked]).toEqual([0, []]);
    expect(ran.stdout).toContain('To remove what you changed too, run:');
    expect(ran.stdout).toContain('\n   Dry run: nothing was written.\n');
  });

  it('says calmly that nothing is set up, with the exit code of before', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runUninstall(dir, [], { interactive: true });
    expect(ran.stdout).toContain('There is nothing to remove.');
    expect(ran.code).toBe((await runUninstall(dir, ['--yes'])).code);
  });

  it('keeps a changed file, says so and how to take it too', async () => {
    const dir = await initialisedProject();
    edit(dir, WHY, (text) => `${text}\nAsk Ada.\n`);
    const ran = await runUninstall(dir, [], { interactive: true, answers: ['yes'] });
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain('remove --force');
    expect(ran.stdout).toMatch(/Removed, except 1 file you changed:\n +\.claude\/skills\/why\/SKILL\.md\n/u);
    expect(ran.stdout).toContain('Commit, then start Claude Code again.');
    expect(exists(dir, WHY)).toBe(true);
  });
});

it('gives the command in a sentence a line of its own', () => {
  expect(draw(KEPT)(plainTheme(40))).toMatch(/^ +claude plugin disable a@b --scope project$/mu);
});
