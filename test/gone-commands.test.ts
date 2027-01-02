import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { runInit, runUpdate } from './init-helpers.js';
import { projectWithOldNames, skillOf } from './old-names-helpers.js';
import { edit, read } from './update-helpers.js';

const MAP = 'docs/architecture.md';
const SAYS_WRITE = 'Warning: write /';
const SETUP = { brand: BRAND } as const;

/** What `update` says of an old project whose map has no old command but in `line`. */
async function saidOfMap(line: string, change: (dir: string) => void = () => undefined): Promise<string> {
  const dir = await projectWithOldNames();
  edit(dir, MAP, (text) => `${text.replaceAll(/\/(?:update-)?map\b/gu, 'it')}\n${line}\n`);
  change(dir);
  return (await runUpdate(dir, ['--yes'], SETUP)).stderr;
}

describe('a page of the user’s that names a command under its old name', () => {
  it('is named by the update that takes the command away, once, and stays as it is', async () => {
    const dir = await projectWithOldNames();
    edit(dir, MAP, (text) => `${text}\nRun \`/update-map\`, then /adr. See docs/adr/0000-template.md.\n`);
    const page = read(dir, MAP);
    const update = async (flag: string): Promise<string> => (await runUpdate(dir, [flag], SETUP)).stderr;
    const says = `write /map for /update-map, /decide for /adr in ${MAP}; ${BRAND.displayName} does not change them`;
    expect(await update('--check')).toContain(says);
    expect(await update('--yes')).toContain(says);
    expect(read(dir, MAP)).toBe(page);
    expect(await update('--yes')).not.toContain(SAYS_WRITE);
  });

  it('is not named by init, which leaves the old command there', async () => {
    const dir = await projectWithOldNames();
    edit(dir, MAP, (text) => `${text}\nRun /update-map.\n`);
    expect((await runInit(dir, ['--yes'], SETUP)).stderr).not.toContain(SAYS_WRITE);
    expect(existsSync(path.join(dir, skillOf('update-map')))).toBe(true);
  });

  it.each([
    'docs/adr/0001.md',
    './adr',
    '/adr/0001.md',
    '/handoff.md',
    '/adr-notes',
    'https://example.com/adr',
  ])('is no page that holds only %s', async (text) => {
    expect(await saidOfMap(`See ${text} first.`)).not.toContain(SAYS_WRITE);
  });

  it('is none where the user changed that command, which stays and works', async () => {
    const changed = await saidOfMap('End with /handoff.', (dir) => {
      edit(dir, skillOf('handoff'), (text) => `${text}\nAsk Ada first.\n`);
    });
    expect(changed).not.toContain(SAYS_WRITE);
    expect(await saidOfMap('End with /handoff.')).toContain(`write /save for /handoff in ${MAP}`);
  });
});
