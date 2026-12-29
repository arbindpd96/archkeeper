import { appendFileSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectView } from '../src/cli/inspect-view.js';
import { BRAND } from '../src/core/brand.js';
import type { ListedFinding } from '../src/core/inspect/listing.js';
import { canSymlink, realTemp } from './helpers.js';
import { KIT, runInit } from './init-helpers.js';
import { inspected, SETTINGS } from './inspect-settings-helpers.js';

const CONFIG = `${BRAND.stateDir}/config.json`;
const GUARD = `${BRAND.hookDir}/guard-bash.mjs`;

interface Settings {
  hooks: Record<string, { hooks: unknown[] }[]>;
}

const hooksOf = (root: string): readonly ListedFinding[] =>
  inspected(root).findings.filter(({ id }) => id.startsWith('hook-'));

/** Whether the report calls the guard's hook the kit's own; undefined when it is not listed. */
const isKits = (root: string): boolean | undefined =>
  hooksOf(root).find(({ text }) => text?.includes('guard-bash') === true)?.kit;

async function installed(preset = 'full'): Promise<string> {
  const root = realTemp({ 'package.json': '{ "devDependencies": { "prettier": "3.0.0" } }' });
  const { code, stderr } = await runInit(root, ['--yes', '--preset', preset], { brand: BRAND });
  if (code !== 0) throw new Error(stderr);
  return root;
}

function edit(root: string, change: (text: string) => string): void {
  const file = path.join(root, SETTINGS);
  const before = readFileSync(file, 'utf8');
  const after = change(before);
  if (after === before) throw new Error('the edit changed nothing');
  writeFileSync(file, after);
}

const readSettings = (root: string): Settings =>
  JSON.parse(readFileSync(path.join(root, SETTINGS), 'utf8')) as Settings;

describe("the kit's own hooks (ADR-0020, R7)", () => {
  const presets = KIT.presets.map(({ name }) => name);

  it.each(presets)('of a fresh %s install are all listed as the kit’s', async (preset) => {
    const root = await installed(preset);
    const groups = Object.values(readSettings(root).hooks).flat();
    const hooks = hooksOf(root);
    expect(hooks).toHaveLength(groups.length);
    expect(hooks.every(({ kit, kind }) => kit && kind === 'runs')).toBe(true);
  });

  it('are not the kit’s once their script differs in one byte, or is missing', async () => {
    const root = await installed();
    const script = path.join(root, GUARD);
    const bytes = readFileSync(script, 'utf8');
    expect(isKits(root)).toBe(true);
    const others = [`${bytes} `, `\uFEFF${bytes}`, bytes.slice(1), bytes.replaceAll('\n', '\r\n')];
    for (const other of others) {
      expect(other).not.toBe(bytes);
      writeFileSync(script, other);
      expect(isKits(root)).toBe(false);
    }
    renameSync(script, `${script}.old`);
    expect(isKits(root)).toBe(false);
  });

  it.each([
    ['a field added', '"timeout": 10', '"timeout": 10, "async": true'],
    ['a value changed', '"timeout": 10', '"timeout": 11'],
    ['another program', '"command": "node"', '"command": "./node"'],
    ['another matcher', '"matcher": "Bash"', '"matcher": "Bas"'],
    ['another event', '"PreToolUse"', '"PostToolUseFailure"'],
  ])('are not the kit’s with %s', async (_name, from, to) => {
    const root = await installed();
    edit(root, (text) => text.replaceAll(from, to));
    expect(isKits(root)).toBe(false);
  });

  it('are not the kit’s in a group with one hook more', async () => {
    const root = await installed();
    const settings = readSettings(root);
    settings.hooks.PreToolUse?.[0]?.hooks.push({ type: 'command', command: 'echo a' });
    edit(root, () => JSON.stringify(settings));
    expect(hooksOf(root).filter(({ text }) => text === 'echo a')).toMatchObject([{ kit: false }]);
    expect(isKits(root)).toBe(false);
  });

  it.skipIf(!canSymlink())('are not the kit’s behind a link to the same bytes', async () => {
    const root = await installed();
    const moved = path.join(root, 'moved.mjs');
    renameSync(path.join(root, GUARD), moved);
    symlinkSync(path.relative(path.join(root, BRAND.hookDir), moved), path.join(root, GUARD), 'file');
    expect(isKits(root)).toBe(false);
    expect(hooksOf(root).some(({ kit }) => kit)).toBe(true);
  });

  it('are compared within the folder that holds their settings', async () => {
    const root = await installed();
    const script = readFileSync(path.join(root, GUARD), 'utf8');
    const settings = readFileSync(path.join(root, SETTINGS), 'utf8');
    expect(isKits(realTemp({ [`inner/${SETTINGS}`]: settings, [GUARD]: script }))).toBe(false);
    expect(isKits(realTemp({ [`inner/${SETTINGS}`]: settings, [`inner/${GUARD}`]: script }))).toBe(true);
  });

  it('are read once, however often a file registers them', async () => {
    const root = await installed();
    const first = readSettings(root).hooks.PreToolUse?.[0];
    edit(root, () => JSON.stringify({ hooks: { PreToolUse: Array.from({ length: 2_000 }, () => first) } }));
    const view = inspectView(root);
    const reads: string[] = [];
    const read = (file: string): ReturnType<typeof view.read> => {
      reads.push(file);
      return view.read(file);
    };
    expect(inspected(root, { ...view, read }).counts.runs).toBe(2_000);
    expect(reads.filter((file) => file === GUARD)).toHaveLength(1);
  });
});

describe("the commands that the folder gives the kit's own hooks", () => {
  const options = {
    'stop-check': { 'checks.stop': ['npm', 'test'] },
    'format-on-edit': { commands: [['node', 'a.mjs'], ['true']] },
  };
  const commandsOf = (root: string): unknown[] =>
    inspected(root)
      .findings.filter(({ id }) => id === 'kit-config-command')
      .map(({ text, kit }) => [text, kit]);

  it('are listed, and are never the kit’s', async () => {
    const root = await installed();
    writeFileSync(path.join(root, CONFIG), JSON.stringify({ options }));
    expect(commandsOf(root)).toEqual([
      ['node a.mjs', false],
      ['npm test', false],
      ['true', false],
    ]);
  });

  it('are not checked when the config cannot be read strictly', async () => {
    const root = await installed();
    appendFileSync(path.join(root, CONFIG), '//');
    expect(inspected(root).notChecked.map(({ file }) => file)).toEqual([CONFIG]);
  });

  it('are left out where no hook of the kit reads them', () => {
    expect(commandsOf(realTemp({ [CONFIG]: JSON.stringify({ options }), [SETTINGS]: '{}' }))).toEqual([]);
  });
});
