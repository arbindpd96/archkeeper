import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { configure, edit, kitWith, NEXT, read } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const SIDECAR = TEST_BRAND.sidecarSuffix;

// The kit after NEXT, whose why skill changes once more.
const LATER = {
  version: '1.2.0',
  catalog: kitWith({
    'modules/knowledge/files/skill-why.md': (text) =>
      `${text}\nCite the newest decision first.\nThen the oldest.\n`,
  }),
} as const;

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe("update's plan rows say what the apply does (#40, ADR-0014)", () => {
  it('says a blocks file with an edited block is updated but for the edit, when it drops another block', async () => {
    const dir = await initialised();
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    configure(dir, { modules: { remove: ['knowledge'] } });
    const result = await runUpdate(dir, ['--yes'], NEXT);
    expect(result.code).toBe(2);
    expect(read(dir, 'AGENTS.md')).toContain('Think hard before coding.');
    expect(read(dir, 'AGENTS.md')).not.toContain('acmekit:begin knowledge');
    expect(result.stdout).toContain(
      `  conflict  AGENTS.md: updated but for your edits; the kit version goes to AGENTS.md${SIDECAR}\n`,
    );
    expect(result.stdout).not.toContain('AGENTS.md: kept as it is');
  });

  it('lists the kit version a sidecar the user edited holds back, in place of the waiting sidecar', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(2);
    edit(dir, `${WHY}${SIDECAR}`, (text) => `${text}\nMy review notes.\n`);
    const result = await runUpdate(dir, ['--dry-run', '--verbose'], LATER);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(
      `  kept      ${WHY}: the user changed it; ${WHY}${SIDECAR} was edited or is not the kit's, so it is left alone and the kit version is not offered; delete it once reviewed, and the next run offers the newest one\n`,
    );
    expect(result.stdout).not.toContain(`waits     ${WHY}${SIDECAR}`);
  });
});
