import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isOwnText } from '../src/core/merge3/own-text.js';
import { fixtureCopy, REPO_ROOT, writeFiles } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { dropBases, edit, NEXT, read, reportOf } from './update-helpers.js';
import { WHY } from './update-merge-paths.js';

// This repository's own skills at 509ba8c, written by hand before the kit's took their place.
const SKILLS = ['adr', 'handoff', 'new-feature', 'update-map', 'why'];
const ownSkill = (name: string): string =>
  readFileSync(path.join(REPO_ROOT, `test/fixtures/own-skills/${name}.txt`), 'utf8');
const skillAt = (name: string): string => `.claude/skills/${name}/SKILL.md`;
const SIDECAR = `${WHY}${TEST_BRAND.sidecarSuffix}`;

async function initialised(files: Record<string, string> = {}): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, files);
  await runInit(dir, ['--yes']);
  return dir;
}

/** A project whose user kept a `why` skill of their own and settled the sidecar as the docs say. */
async function settled(): Promise<string> {
  const dir = await initialised({ [WHY]: ownSkill('why') });
  rmSync(path.join(dir, SIDECAR));
  expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('isOwnText tells a skill of the same name from the kit’s, edited', () => {
  it.each(SKILLS)('takes the hand-written %s as the user’s own, and the kit’s as the kit’s', async (name) => {
    const kit = read(await initialised(), skillAt(name));
    expect(isOwnText(kit, ownSkill(name))).toBe(true);
    const [step = ''] = kit.split('\n').filter((line) => line.startsWith('2. '));
    expect(isOwnText(kit, `# Ours\n\nAll of it is new.\n\n${step.replace('2.', '7.')}\r\n`)).toBe(false);
  });

  const KIT =
    '---\nname: why\n---\n\n# Why the code is so\n\n- Read the records.\n- Search the records in this order.\n';

  it.each([
    [
      'the frontmatter and a heading',
      '---\nname: why\n---\n\n# Why the code is so\n\nAsk Ada about it all.\n',
      true,
    ],
    ['a line of three words', '- Read the records.\n', true],
    ['nothing at all', '', true],
    ['one longer line', 'Ours.\n\n* Search the records in this order.\n', false],
  ])('with %s of the kit left: own is %s', (_what, yours, own) => {
    expect(isOwnText(KIT, yours)).toBe(own);
  });
});

describe('a skill the user had before the kit (ADR-0014)', () => {
  it('gets each new kit version beside it, once, and never a conflict in it', async () => {
    const dir = await settled();
    const update = async (): Promise<ReturnType<typeof reportOf>> =>
      reportOf((await runUpdate(dir, ['--yes', '--json'], NEXT)).stdout);
    expect(await update()).toMatchObject({ exitCode: 2, sidecars: [SIDECAR], conflicts: [] });
    expect(read(dir, WHY)).toBe(ownSkill('why'));
    rmSync(path.join(dir, SIDECAR));
    expect(await update()).toMatchObject({ exitCode: 0, sidecars: [], conflicts: [] });
    expect(await update()).toMatchObject({ exitCode: 0, sidecars: [], conflicts: [] });
    expect(read(dir, WHY)).toBe(ownSkill('why'));
  });

  it('stays with uninstall --force, which says why, while an edited kit skill goes', async () => {
    const dir = await settled();
    edit(dir, skillAt('adr'), (text) => `${text}\nAsk Ada first.\n`);
    const { code, stdout } = await runUninstall(dir, ['--yes', '--force']);
    expect(code).toBe(2);
    expect(stdout).toContain(
      `  kept      ${WHY}: no line of the kit is left in it, so it counts as yours and stays even with --force\n`,
    );
    expect(stdout).toContain(`  removes   ${skillAt('adr')}: the user changed it; --force removes it\n`);
    expect(read(dir, WHY)).toBe(ownSkill('why'));
  });

  it('stays with --force too where the base copy that would tell is gone', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    dropBases(dir);
    const { stdout } = await runUninstall(dir, ['--yes', '--force']);
    expect(stdout).toContain(
      `  kept      ${WHY}: its base copy is missing or damaged, so the kit cannot tell`,
    );
    expect(read(dir, WHY)).toContain('Ask Ada first.');
  });
});
