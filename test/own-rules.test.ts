import { describe, expect, it } from 'vitest';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runDoctor, runInit, unfolded } from './init-helpers.js';

const ALREADY = 'Claude already reads';
/** Text that check estimates at this many tokens. */
const rules = (tokens: number): string => `${'word '.repeat((tokens * 4) / 5 - 1)}end.\n`;

function project(files: Readonly<Record<string, string>>): string {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, files);
  return dir;
}

describe("setup beside a project's own long rules", () => {
  it.each([
    ['medium', 'We add about 1,800, or about 1,400 with the size small.'],
    ['full', 'We add about 1,900, or about 1,400 with the size small.'],
    ['small', 'We add about 1,400.'],
  ])('says what Claude reads already and what %s adds', async (preset, added) => {
    const dir = project({ 'AGENTS.md': rules(9_700) });
    const said = `${ALREADY} about 9,700 tokens of your rules at every start. ${added}`;
    const script = await runInit(dir, ['--dry-run', '--preset', preset]);
    expect(unfolded(script.stdout)).toContain(`${said} Stack:`);
    const person = await runInit(dir, ['--dry-run', '--preset', preset], { interactive: true });
    expect(unfolded(person.stdout)).toContain(`Rules ${said} Undo`);
  });

  it('counts as check does, with the files that CLAUDE.md imports', async () => {
    const dir = project({ 'CLAUDE.md': '@docs/rules.md\n', 'docs/rules.md': rules(5_000) });
    expect((await runDoctor(dir)).stdout).toContain('about 5,004 tokens');
    expect((await runInit(dir, ['--dry-run'])).stdout).toContain(`${ALREADY} about 5,000 tokens`);
  });

  it.each([
    ['no rules', {}],
    ['short rules', { 'AGENTS.md': rules(3_900) }],
    ['a long file that Claude reads only on demand', { 'docs/guide.md': rules(9_000) }],
  ])('says nothing beside %s', async (_name, files) => {
    expect((await runInit(project(files), ['--dry-run'])).stdout).not.toContain(ALREADY);
  });

  it('says it once: not in a project that is set up, whose files hold our lines too', async () => {
    const dir = project({ 'AGENTS.md': rules(5_000) });
    expect((await runInit(dir, ['--yes'])).stdout).toContain(ALREADY);
    expect((await runInit(dir, ['--yes', '--preset', 'full'])).stdout).not.toContain(ALREADY);
  });
});
