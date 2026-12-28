import { describe, expect, it } from 'vitest';
import { MergeError } from '../src/core/errors.js';
import { parseDocument } from '../src/core/json-entries.js';
import { MAX_NESTING, parseJson, tooDeepAt } from '../src/core/json.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitRan, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { edit, LOCK, read, SETTINGS } from './update-helpers.js';

const LOCAL = '.claude/settings.local.json';
const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const LEVELS = 200_000;
const OPEN = '['.repeat(LEVELS);
const DEEP = `${OPEN}${']'.repeat(LEVELS)}`;
const TOO_DEEP = `nests more than ${String(MAX_NESTING)} levels deep`;
const UNREAD = `read for the plan: could not be read (its JSON ${TOO_DEEP}), so the kit wrote nothing`;
const FORMS = [
  ['closed', DEEP],
  ['unclosed', OPEN],
] as const;

type Command = (dir: string, args: string[]) => Promise<InitRan>;

async function installed(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

async function refuses(dir: string, command: Command, args: string[], message: string): Promise<void> {
  const before = projectText(dir);
  const result = await command(dir, args);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain(message);
  expect(result.stderr).toContain('Try: ');
  expect(result.stderr).not.toContain('unexpected error');
  expect(projectText(dir)).toBe(before);
}

describe('JSON nested too deep to parse ends in a typed error, not a stack overflow', () => {
  it.each(FORMS)('init refuses %s brackets in either settings file', async (_form, nested) => {
    for (const file of [SETTINGS, LOCAL]) {
      const { dir } = fixtureCopy('ts-app');
      writeFiles(dir, { [file]: `{ "x": ${nested} }\n` });
      await refuses(dir, runInit, ['--yes'], `${file}: ${UNREAD}`);
    }
  });

  it.each(FORMS)('update refuses %s brackets in either settings file', async (_form, nested) => {
    for (const file of [SETTINGS, LOCAL]) {
      const dir = await installed();
      writeFiles(dir, { [file]: `{ "x": ${nested} }\n` });
      await refuses(dir, runUpdate, ['--yes'], `${file}: ${UNREAD}`);
      await refuses(dir, runUpdate, ['--check'], `${file}: ${UNREAD}`);
    }
  });

  it('uninstall refuses them in settings.json, and keeps every bundle when only the local settings hold them', async () => {
    const dir = await installed();
    const settings = read(dir, SETTINGS);
    writeFiles(dir, { [SETTINGS]: `{ "x": ${DEEP} }\n` });
    await refuses(dir, runUninstall, ['--yes'], `${SETTINGS}: ${UNREAD}`);
    writeFiles(dir, { [SETTINGS]: settings, [LOCAL]: `{ "x": ${DEEP} }\n` });
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(result.stdout).toContain(`${LOCAL} is not a file the kit reads`);
    expect(read(dir, `${TEST_BRAND.hookDir}/guard-bash.mjs`)).not.toBe('');
  });

  it('a merge into .mcp.json refuses them, and uninstall ignores them where the kit owns nothing', async () => {
    const text = `{ "x": ${DEEP} }\n`;
    expect(() => parseDocument('.mcp.json', text)).toThrow(MergeError);
    expect(() => parseDocument('.mcp.json', text)).toThrow(`.mcp.json: line 1, column 507: ${TOO_DEEP}`);
    const dir = await installed();
    writeFiles(dir, { '.mcp.json': text });
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, '.mcp.json')).toBe(text);
  });

  it.each([
    ['closed config', CONFIG, DEEP],
    ['unclosed config', CONFIG, OPEN],
    ['closed lock', LOCK, DEEP],
    ['unclosed lock', LOCK, OPEN],
  ])('init and update refuse %s brackets', async (_name, file, nested) => {
    const dir = await installed();
    edit(dir, file, (text) => `{ "x": ${nested},${text.slice(text.indexOf('{') + 1)}`);
    await refuses(dir, runInit, ['--yes', '--modules', '-safety'], TOO_DEEP);
    await refuses(dir, runUpdate, ['--yes'], TOO_DEEP);
  });

  it.each(FORMS)('init skips a package.json of %s brackets with a warning', async (_form, nested) => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { 'package.json': `{ "x": ${nested} }` });
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(`${TOO_DEEP}, so it was skipped`);
  });
});

describe('tooDeepAt', () => {
  const nested = (levels: number): string => `${'['.repeat(levels)}${']'.repeat(levels)}`;

  it('allows the limit and names the first bracket past it', () => {
    expect(tooDeepAt(nested(MAX_NESTING))).toBeUndefined();
    expect(tooDeepAt(nested(MAX_NESTING + 1))).toBe(MAX_NESTING);
    expect(tooDeepAt('{"a":'.repeat(MAX_NESTING + 1))).toBe(MAX_NESTING * 5);
  });

  it('counts depth, not brackets, and none in a string or a comment', () => {
    const many = '['.repeat(MAX_NESTING + 1);
    expect(tooDeepAt(`[${'[],'.repeat(LEVELS)}1]`)).toBeUndefined();
    expect(tooDeepAt(`{ "a": "${many}", /* ${many} */ "b": 1 } // ${many}`)).toBeUndefined();
  });

  it('is not misled by a closing bracket that closes nothing', () => {
    expect(tooDeepAt(`${']'.repeat(LEVELS)}${'['.repeat(MAX_NESTING + 1)}`)).toBe(LEVELS + MAX_NESTING);
    expect(tooDeepAt('[},'.repeat(LEVELS))).toBe(MAX_NESTING * 3);
  });

  it('gives parseJson the line and column', () => {
    const result = parseJson(`\n${OPEN}`);
    expect(result).toMatchObject({
      ok: false,
      finding: { location: `line 2, column ${String(MAX_NESTING + 1)}` },
    });
  });
});
