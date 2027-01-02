import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import { blockParts, parseBlocks } from '../src/core/blocks-file.js';
import { BRAND } from '../src/core/brand.js';
import { contentHash } from '../src/core/hash.js';
import { render } from '../src/core/render.js';
import { toLf } from '../src/core/text.js';
import { fixtureCopy, REPO_ROOT, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { EMPTY_VALUES, existingClaudeSetup, KIT, runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const PRESETS = KIT.presets.map((preset) => preset.name);
const FIXTURES = ['ts-app', 'py-app', 'mixed'] as const;
const TS_APP_OPTIONS = JSON.parse(
  readFileSync(path.join(REPO_ROOT, 'examples/ts-app/.prettierrc.json'), 'utf8'),
) as prettier.Options;
const OPTIONS: readonly (readonly [string, prettier.Options])[] = [
  ['default options', {}],
  ["ts-app's .prettierrc.json", TS_APP_OPTIONS],
];
const LOCK = `${TEST_BRAND.stateDir}/lock.json`;
const SETTINGS = '.claude/settings.json';
const OWN_SETTINGS = '{\n  "model": "opus"\n}\n';
const STATE_FILES = [LOCK, `${TEST_BRAND.stateDir}/config.json`, SETTINGS];

interface LockShape {
  readonly files: Readonly<Record<string, { readonly base: string | null }>>;
  readonly blocks: Readonly<Record<string, Readonly<Record<string, { readonly base: string | null }>>>>;
}

function lockOf(dir: string): LockShape {
  return JSON.parse(readFileSync(path.join(dir, LOCK), 'utf8')) as LockShape;
}

// Every Markdown file the kit wrote: its blocks files, and the owned skills and create-only docs it wrote whole.
function kitMarkdown(dir: string): string[] {
  const lock = lockOf(dir);
  const whole = Object.entries(lock.files).filter(([, entry]) => entry.base !== null);
  const files = [...Object.keys(lock.blocks), ...whole.map(([file]) => file)];
  return files.filter((file) => file.endsWith('.md')).sort();
}

function readText(dir: string, file: string): string {
  return readFileSync(path.join(dir, file), 'utf8');
}

async function formatted(text: string, file: string, options: prettier.Options): Promise<string> {
  return prettier.format(text, { ...options, filepath: file });
}

// What `prettier --write` does to the files: every file in `files` rewritten as Prettier prints it.
async function prettierWrite(
  dir: string,
  files: readonly string[],
  options: prettier.Options,
): Promise<void> {
  for (const file of files) {
    writeFileSync(path.join(dir, file), await formatted(readText(dir, file), file, options));
  }
}

function blockBodies(dir: string, file: string): Map<string, string> {
  const parts = blockParts(parseBlocks(file, readText(dir, file), TEST_BRAND));
  return new Map([...parts].map(([id, part]) => [id, toLf(part.body)]));
}

function expectBlocksAsLocked(dir: string, file: string, before: ReadonlyMap<string, string>): void {
  const after = blockBodies(dir, file);
  expect(after).toEqual(before);
  for (const [id, body] of after) expect(contentHash(body)).toBe(lockOf(dir).blocks[file]?.[id]?.base);
}

describe.each(FIXTURES)('Prettier on a fresh %s', (fixture) => {
  it.each(PRESETS.flatMap((preset) => OPTIONS.map(([name, options]) => [preset, name, options] as const)))(
    'with the %s preset changes no Markdown file the kit writes, with %s',
    async (preset, _name, options) => {
      const { dir } = fixtureCopy(fixture);
      expect((await runInit(dir, ['--yes', '--preset', preset])).code).toBe(0);
      const files = kitMarkdown(dir);
      expect(files).toEqual(expect.arrayContaining(['AGENTS.md', 'CLAUDE.md']));
      for (const file of files) {
        const text = readText(dir, file);
        expect(await formatted(text, file, options), file).toBe(text);
      }
    },
  );
});

// Run as the real brand: how long the folder of the hooks is decides whether Prettier would join a line.
describe.each(OPTIONS)('Prettier on the settings the kit writes, with %s', (_name, options) => {
  async function expectStable(text: string): Promise<void> {
    expect(await formatted(text, SETTINGS, options)).toBe(text);
  }

  it.each([...KIT.modules.keys()])('changes nothing of what %s brings', async (id) => {
    const kit = KIT.modules.get(id);
    const tree = render(kit === undefined ? [] : [kit], { stack: ['ts'], values: EMPTY_VALUES }, BRAND);
    for (const { content } of tree.get(SETTINGS) ?? []) await expectStable(content);
  });

  it.each(
    PRESETS.flatMap((preset) => [{}, { [SETTINGS]: OWN_SETTINGS }].map((own) => [preset, own] as const)),
  )('changes nothing of a whole file with the %s preset, set up over %j', async (preset, own) => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, own);
    const args = ['--yes', '--preset', preset];
    expect((await runInit(dir, args, { brand: BRAND })).code).toBe(0);
    const text = readText(dir, SETTINGS);
    expect(text).toContain(`${BRAND.hookDir}/`);
    await expectStable(text);
  });
});

describe('Prettier around the kit blocks', () => {
  it.each(PRESETS)(
    'leaves every block in a user setup with the %s preset as its lock base records it',
    async (preset) => {
      const dir = existingClaudeSetup();
      await runInit(dir, ['--yes', '--preset', preset]);
      for (const file of ['AGENTS.md', 'CLAUDE.md']) {
        const before = blockBodies(dir, file);
        await prettierWrite(dir, [file], {});
        expectBlocksAsLocked(dir, file, before);
      }
    },
  );

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])(
    'keeps every block body while it reformats unformatted user text, with %s line endings',
    async (_name, eol) => {
      const { dir } = fixtureCopy('ts-app');
      const lines = (...text: string[]): string => text.map((line) => `${line}${eol}`).join('');
      writeFiles(dir, {
        'CLAUDE.md': lines(
          'Billing service',
          '===',
          '*  run   make test',
          '+ then push',
          '|a|b|',
          '|-|-|',
          '|1|2|',
        ),
        'AGENTS.md': lines(
          '# Rules',
          'Never log card numbers.  ',
          '1) ask first',
          '2) then act',
          '<div>',
          'x',
          '</div>',
        ),
      });
      await runInit(dir, ['--yes', '--preset', 'full']);
      for (const file of ['AGENTS.md', 'CLAUDE.md']) {
        const before = blockBodies(dir, file);
        await prettierWrite(dir, [file], {});
        expectBlocksAsLocked(dir, file, before);
      }
    },
  );

  it('leaves a project that prettier --write reformatted with nothing to change on the next init', async () => {
    const { dir } = fixtureCopy('mixed');
    await runInit(dir, ['--yes', '--preset', 'small']);
    const lock = readText(dir, LOCK);
    // Prettier joins the lock's list of modules only while it fits on one line, which takes more than 80 columns.
    await prettierWrite(dir, [...kitMarkdown(dir), ...STATE_FILES], { printWidth: 120 });
    expect(readText(dir, LOCK)).not.toBe(lock);
    const before = projectText(dir);
    const again = await runInit(dir, ['--json']);
    expect(again.code).toBe(0);
    const result = JSON.parse(again.stdout) as {
      plan: readonly { ops: readonly { kind: string }[] }[];
      applied: { changed: boolean };
    };
    expect(result.plan.flatMap((entry) => entry.ops).filter((op) => op.kind !== 'skip')).toEqual([]);
    expect(result.applied.changed).toBe(false);
    expect(projectText(dir)).toBe(before);
  });
});
