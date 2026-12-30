import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit, runModules, runTokens, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { edit, read } from './update-helpers.js';

const TOKENS = 'docs/design/design.tokens.json';
const DESIGN = 'docs/design/DESIGN.md';
const OURS = JSON.stringify({ space: { small: { $type: 'dimension', $value: { value: 8, unit: 'px' } } } });
const NEW = JSON.stringify({ brand: { $type: 'number', $value: 7 } });

/** A project with the module on, and the files given. */
async function designProject(files: Record<string, string>, args: readonly string[] = []): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, files);
  const ran = await runInit(dir, ['--yes', '--preset', 'small', '--modules=+design-system', ...args]);
  expect(ran.code, ran.stderr).toBe(0);
  return dir;
}

function importing(dir: string, text: string): ReturnType<typeof runTokens> {
  writeFiles(dir, { 'export.json': text });
  return runTokens(dir, ['import', path.join(dir, 'export.json'), '--yes']);
}

describe('the design-system module in less common states', () => {
  it('says how to get a first token in words that hold where the token file was deleted', async () => {
    const dir = await designProject({});
    renameSync(path.join(dir, TOKENS), path.join(dir, 'old.json'));
    await runModules(dir, ['disable', 'design-system', '--yes']);
    const { stdout } = await runModules(dir, ['enable', 'design-system', '--yes']);
    expect(existsSync(path.join(dir, TOKENS))).toBe(false);
    const told = /save (\S+) with one as its whole text, such as (\{.*\}) and then run/;
    const [, file = '', example = ''] = told.exec(stdout) ?? [];
    expect(file).toBe(TOKENS);
    expect(read(dir, DESIGN)).toContain('save that file with a first token as its whole text');
    writeFiles(dir, { [file]: example });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, DESIGN)).toContain('| `space.small` | dimension | `8px` |');
  });

  it('imports without a word about a changed table while it is off, since update renews none', async () => {
    const dir = await designProject({ [TOKENS]: OURS });
    edit(dir, DESIGN, (text) => text.replace('| `8px`', '| `9px`'));
    await runModules(dir, ['disable', 'design-system', '--yes']);
    const table = read(dir, DESIGN);
    expect(table).toContain('`9px`');
    const ran = await importing(dir, NEW);
    expect([ran.code, ran.stderr]).toEqual([0, '']);
    expect(read(dir, TOKENS)).toContain('"brand"');
    await runUpdate(dir, ['--yes']);
    expect(read(dir, DESIGN)).toBe(table);
  });

  it('imports tokens while the config is broken, since only a table without any needs it', async () => {
    const dir = await designProject({ [TOKENS]: OURS });
    writeFiles(dir, { [`${TEST_BRAND.stateDir}/config.json`]: '<<<<<<< ours\n{}\n' });
    const ran = await importing(dir, NEW);
    expect(ran.code, ran.stderr).toBe(0);
    expect(read(dir, DESIGN)).toContain('`brand`');
  });

  it('names the skill of the plugin in a table an import leaves without tokens, as update does', async () => {
    const dir = await designProject({}, ['--skills', 'plugin']);
    const ran = await importing(dir, '{ "$description": "Ours." }');
    expect(ran.code, ran.stderr).toBe(0);
    expect(read(dir, DESIGN)).toContain(`\`/${TEST_BRAND.pluginName}:sync-design\``);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });
});
