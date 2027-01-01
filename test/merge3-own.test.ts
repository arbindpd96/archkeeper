import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isOwnText } from '../src/core/merge3/own-text.js';
import { FORMER_SLASH } from '../src/core/slash-names.js';
import { fixtureCopy, REPO_ROOT, writeFiles } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { dropBases, edit, NEXT, read, reportOf } from './update-helpers.js';
import { WHY } from './update-merge-paths.js';

// This repository's own skills at 509ba8c, written by hand before the kit's took their place.
const SKILLS = ['adr', 'handoff', 'new-feature', 'update-map', 'why'];
const ownSkill = (name: string): string =>
  readFileSync(path.join(REPO_ROOT, `test/fixtures/own-skills/${name}.txt`), 'utf8');
const skillAt = (name: string): string => `.claude/skills/${FORMER_SLASH.get(name) ?? name}/SKILL.md`;
const SIDECAR = `${WHY}${TEST_BRAND.sidecarSuffix}`;
const OURS = Array.from({ length: 30 }, (_, at) => `- Our own rule number ${String(at + 1)}.`).join('\n');

async function initialisedBeside(files: Record<string, string> = {}): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, files);
  await runInit(dir, ['--yes']);
  return dir;
}

/** The first numbered steps of a kit skill, as a user would copy them into their own under other numbers. */
function stepsOf(kit: string, count: number): string {
  const steps = kit.split('\n').filter((line) => /^\d\. /.test(line));
  expect(steps.length).toBeGreaterThan(count);
  return steps
    .slice(0, count)
    .map((step) => `${step.replace(/^\d/, '7')}\n`)
    .join('');
}

/** A kit skill with the user's thirty lines under its first paragraph and every line of the kit's kept. */
const extended = (kit: string): string => kit.replace(/\n\n1\. /, `\n\n${OURS}\n\n1. `);

/** A project whose user kept a `why` skill of their own, took steps over from the sidecar and settled it. */
async function settled(steps = 0): Promise<{ dir: string; own: string }> {
  const dir = await initialisedBeside({ [WHY]: ownSkill('why') });
  const own = `${ownSkill('why')}${stepsOf(read(dir, SIDECAR), steps)}`;
  writeFiles(dir, { [WHY]: own });
  rmSync(path.join(dir, SIDECAR));
  expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
  return { dir, own };
}

describe('isOwnText tells a skill of the same name from the kit’s, edited', () => {
  it.each(SKILLS)(
    'takes the hand-written %s as the user’s own, with a step or two of the kit’s',
    async (name) => {
      const kit = read(await initialisedBeside(), skillAt(name));
      for (const steps of [0, 1, 2]) {
        expect(isOwnText(kit, `${ownSkill(name)}${stepsOf(kit, steps)}`), String(steps)).toBe(true);
      }
      expect(extended(kit)).toContain(OURS);
      expect(isOwnText(kit, extended(kit))).toBe(false);
    },
  );

  const HEAD = '---\nname: why\ndescription: Say why the code is so.\n---\n\n# Why the code is so\n\n';
  const LINES = [
    'Search the records in this order.',
    'Read each decision that you find.',
    'Cite the file and the line.',
    'Say so when nothing is recorded.',
  ];
  const listed = (lines: readonly string[]): string => lines.map((line) => `- ${line}\n`).join('');
  const KIT = `${HEAD}- Read the records.\n${listed(LINES)}`;
  const reworded = (count: number): string =>
    `${HEAD}${listed(LINES.map((line, at) => (at < count ? `Please: ${line}` : line)))}`;

  it.each([
    ['the frontmatter and a heading left', true, `${HEAD}Ask Ada about it all.\n`],
    ['a line of three words left', true, '- Read the records.\n'],
    ['nothing at all left', true, ''],
    ['only white space left', true, '\r\n\r\n'],
    ['one line left, three times', true, listed(Array.from({ length: 3 }, () => LINES[0] ?? ''))],
    ['three of four lines reworded', true, reworded(3)],
    ['half of the lines reworded', false, reworded(2)],
    ['half of the lines left, with Windows line endings', false, reworded(2).replaceAll('\n', '\r\n')],
    [
      'half of the lines left, indented, under other numbers',
      false,
      `  7. ${LINES[0] ?? ''}\n  8) ${LINES[1] ?? ''}\n`,
    ],
    ['every line left and thirty added', false, `${KIT}${OURS}\n`],
  ])('with %s: own is %s', (_what, own, yours) => {
    expect(isOwnText(KIT, yours)).toBe(own);
  });

  it('takes the file as the user’s own where the kit’s text has no telling line', () => {
    expect(isOwnText(`${HEAD}Read the records.\n`, 'Read the records.\n')).toBe(true);
  });
});

describe('a skill the user had before the kit (ADR-0014)', () => {
  it.each([0, 1, 2])(
    'gets each new kit version beside it, once, and never a conflict in it, with %i kit steps taken over',
    async (steps) => {
      const { dir, own } = await settled(steps);
      const update = async (): Promise<ReturnType<typeof reportOf>> =>
        reportOf((await runUpdate(dir, ['--yes', '--json'], NEXT)).stdout);
      expect(await update()).toMatchObject({ exitCode: 2, sidecars: [SIDECAR], conflicts: [] });
      expect(read(dir, WHY)).toBe(own);
      rmSync(path.join(dir, SIDECAR));
      expect(await update()).toMatchObject({ exitCode: 0, sidecars: [], conflicts: [] });
      expect(await update()).toMatchObject({ exitCode: 0, sidecars: [], conflicts: [] });
      expect(read(dir, WHY)).toBe(own);
    },
  );

  it('stays with uninstall --force, which says why, while an edited kit skill goes', async () => {
    const { dir, own } = await settled(1);
    edit(dir, skillAt('adr'), (text) => `${text}\nAsk Ada first.\n`);
    const { code, stdout } = await runUninstall(dir, ['--yes', '--force']);
    expect(code).toBe(2);
    expect(stdout).toContain(
      `  kept      ${WHY}: less than half of the kit's text is left in it, so it counts as yours and stays even with --force\n`,
    );
    expect(stdout).toContain(`  removes   ${skillAt('adr')}: the user changed it; --force removes it\n`);
    expect(read(dir, WHY)).toBe(own);
  });

  it('stays with --force too where the base copy that would tell is gone', async () => {
    const dir = await initialisedBeside();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    dropBases(dir);
    const { stdout } = await runUninstall(dir, ['--yes', '--force']);
    expect(stdout).toContain(
      `  kept      ${WHY}: its base copy is missing or damaged, so the kit cannot tell`,
    );
    expect(read(dir, WHY)).toContain('Ask Ada first.');
  });
});

describe('a kit skill the user extended', () => {
  it('still gets the new kit version merged, however much longer it is', async () => {
    const dir = await initialisedBeside();
    edit(dir, WHY, extended);
    const report = reportOf((await runUpdate(dir, ['--yes', '--json'], NEXT)).stdout);
    expect(report).toMatchObject({ exitCode: 0, sidecars: [], conflicts: [] });
    expect(read(dir, WHY)).toContain(OURS);
    expect(read(dir, WHY)).toContain('Cite the newest decision first.');
  });
});
