import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { injectedContext, memoryText } from './hook-helpers.js';

const CAN_WAIT = 'The rest of that file can wait until you need it.';
const FULLY = 'Read that file fully before changing code.';
const TEMPLATE = readFileSync(
  path.join(REPO_ROOT, 'modules/feature-memory/files/memory-template.md'),
  'utf8',
);

function contextOf(memory: string, source = 'startup'): string {
  const dir = tempDir();
  writeFiles(dir, {
    [`${BRAND.stateDir}/config.json`]: '{"preset":"full"}',
    'docs/features/login/MEMORY.md': memory,
  });
  return injectedContext(sessionStart.answer({ payload: { source } }, { projectDir: dir, home: tempDir() }));
}

const decisions = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `- decision ${String(index + 1)}`);

describe('session-start sends Claude to the memory file when something that binds is not in the context', () => {
  it.each([
    ['the untouched template', TEMPLATE],
    ['five decisions', memoryText({ decisions: decisions(5) })],
    ['decisions with blank lines between them', memoryText({ decisions: ['- one', '', '- two', '  more'] })],
    ['decisions written as plain text', memoryText({ decisions: ['Count per account.'] })],
    ['empty gotchas', `${memoryText()}\n## Gotchas / don't try again\n\n<!-- none yet -->\n`],
  ])('lets the rest wait for %s', (_, memory) => {
    const context = contextOf(memory);
    expect(context).toContain(CAN_WAIT);
    expect(context).not.toContain(FULLY);
  });

  it.each([
    ['a sixth decision', memoryText({ decisions: decisions(6) })],
    ['a line above the decisions', memoryText({ decisions: ['Never touch the API.', '', '- one'] })],
    ['a gotcha', `${memoryText()}\n## Gotchas / don't try again\n\n- The old mail library drops files.\n`],
    ['an open question', `${memoryText()}\n## Open questions\n\n- ...\n- Which limit?\n`],
    ["a section of the user's own", `${memoryText()}\n## Rules for this feature\n\nNo new packages.\n`],
    ['a second section of the same name', `${memoryText()}\n## Decisions of May\n\n- Keep the old table.\n`],
  ])('asks for the whole file for %s', (_, memory) => {
    for (const source of ['startup', 'compact']) {
      const context = contextOf(memory, source);
      expect(context, source).toContain(FULLY);
      expect(context, source).not.toContain(CAN_WAIT);
    }
  });
});
