import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { existingClaudeSetup, runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { read } from './update-helpers.js';

const GEMINI = 'GEMINI.md';
const IMPORT = '@./AGENTS.md\n';
const marker = (edge: string): string => `<!-- ${TEST_BRAND.markerPrefix}:${edge} agents-import -->`;
const BLOCK = `${marker('begin')}\n\n${IMPORT}\n${marker('end')}\n`;
const OWN = '# Billing\n\nAnswer in short sentences.\n';
const withNote = (text: string): string => text.replace(IMPORT, `${IMPORT}<!-- Ask Kim. -->\n`);

describe('GEMINI.md once --agents drops gemini', () => {
  it.each(['ts-app', 'py-app', 'mixed', 'existing-claude-setup'] as const)(
    'keeps its block on %s until update removes the file, which only the kit wrote, and says so',
    async (fixture) => {
      const dir = fixture === 'existing-claude-setup' ? existingClaudeSetup() : fixtureCopy(fixture).dir;
      await runInit(dir, ['--yes', '--agents', 'gemini']);
      const leftover = `GEMINI.md keeps the kit's block until ${npxLine('update')} takes out what you did not change.`;
      expect((await runInit(dir, ['--yes', '--agents', 'codex'])).stdout).toContain(leftover);
      expect(read(dir, GEMINI)).toBe(BLOCK);
      expect((await runUpdate(dir, ['--yes'])).stdout).toContain('\n  removes   GEMINI.md\n');
      expect(existsSync(path.join(dir, GEMINI))).toBe(false);
      expect((await runInit(dir, ['--yes', '--agents', 'codex'])).stdout).not.toContain(leftover);
    },
  );

  it.each([
    ['had the file before', OWN, (text: string) => text, OWN],
    ['wrote below the block', undefined, (text: string) => `${text}\n${OWN}`, OWN],
    ['wrote above the block', undefined, (text: string) => `${OWN}\n${text}`, OWN],
    ['wrote in the block', undefined, withNote, withNote(BLOCK)],
  ])('stays with every word where a person %s', async (_who, before, write, kept) => {
    const { dir } = fixtureCopy('ts-app');
    if (before !== undefined) writeFiles(dir, { [GEMINI]: before });
    await runInit(dir, ['--yes', '--agents', 'gemini']);
    writeFiles(dir, { [GEMINI]: write(read(dir, GEMINI)) });
    await runInit(dir, ['--yes', '--agents', 'codex']);
    const { stdout } = await runUpdate(dir, ['--yes']);
    expect(read(dir, GEMINI)).toBe(kept);
    expect(stdout).not.toContain('removes   GEMINI.md');
  });
});
