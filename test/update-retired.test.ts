import { describe, expect, it } from 'vitest';
import { commitFiles, fixtureCopy, git } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { kitWith, read, SETTINGS } from './update-helpers.js';

const RULE = 'Bash(git push -f:*)';
const SAFETY = 'modules/safety/module.json';
const KNOWLEDGE = 'modules/knowledge/module.json';
const KNOWLEDGE_BLOCK = '<!-- acmekit:begin knowledge -->';

const dropRule = (text: string): string => text.replace(`,\n      "${RULE}"`, '');
const retireRule = (text: string): string =>
  dropRule(text).replace(
    '\n  "options":',
    `\n  "retiredEntries": { "permissions": { "deny": ["${RULE}"] } },\n  "options":`,
  );
const retireBlock = (text: string): string =>
  text
    .replace(',\n    { "to": "AGENTS.md", "strategy": "blocks", "target": "project" }', '')
    .replace(
      '"blocks": [{ "file": "AGENTS.md", "id": "knowledge", "template": "agents-knowledge.md" }]',
      '"retiredEntries": { "blocks": [{ "file": "AGENTS.md", "id": "knowledge" }] }',
    );

// The next kit, which no longer writes safety's -f rule and knowledge's AGENTS.md block, and retires both.
const RETIRING = {
  version: '1.1.0',
  catalog: kitWith({ [SAFETY]: retireRule, [KNOWLEDGE]: retireBlock }),
} as const;
// The next kit, which drops the same rule without retiring it.
const DROPPING = { version: '1.1.0', catalog: kitWith({ [SAFETY]: dropRule }) } as const;

async function committedInit(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q', '-b', 'main');
  commitFiles(dir, {}, { message: 'fixture' });
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('update and uninstall with a kit that retires an entry (#40, #41, ADR-0014)', () => {
  it('removes a retired rule and block while unchanged, and uninstall then leaves git status empty', async () => {
    const dir = await committedInit();
    expect(read(dir, SETTINGS)).toContain(RULE);
    expect(read(dir, 'AGENTS.md')).toContain(KNOWLEDGE_BLOCK);
    expect((await runUpdate(dir, ['--yes'], RETIRING)).code).toBe(0);
    expect(read(dir, SETTINGS)).not.toContain(RULE);
    expect(read(dir, 'AGENTS.md')).not.toContain(KNOWLEDGE_BLOCK);
    expect((await runUninstall(dir, ['--yes'], RETIRING)).code).toBe(0);
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  });

  it('leaves a rule the kit dropped without retiring it, and lists it, since no module could own it', async () => {
    const dir = await committedInit();
    const result = await runUpdate(dir, ['--yes'], DROPPING);
    expect(result.code).toBe(0);
    expect(read(dir, SETTINGS)).toContain(RULE);
    expect(result.stdout).toContain(
      `  left      ${SETTINGS} permissions.deny ${RULE}: no module of this kit could have written it, so it is left alone\n`,
    );
  });
});
