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

async function installed(preset = 'full', more: readonly string[] = []): Promise<string> {
  const root = realTemp({ 'package.json': '{ "devDependencies": { "prettier": "3.0.0" } }' });
  const { code, stderr } = await runInit(root, ['--yes', '--preset', preset, ...more], { brand: BRAND });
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

  it('are the kit’s in the strict permission preset too, where only the guards refuse on failure', async () => {
    const root = await installed('full', ['--permissions', 'strict']);
    const text = readFileSync(path.join(root, SETTINGS), 'utf8');
    expect(text.match(/"onFailure": "block"/g)).toHaveLength(2);
    expect(hooksOf(root).every(({ kit }) => kit)).toBe(true);
    edit(root, (settings) => settings.replaceAll('"onFailure": "block"', '"onFailure": "allow"'));
    expect(isKits(root)).toBe(false);
  });

  it('are not the kit’s when another hook of the kit refuses on failure', async () => {
    const root = await installed();
    const settings = readSettings(root);
    const [group] = settings.hooks.PreCompact ?? [];
    Object.assign(group?.hooks[0] ?? {}, { onFailure: 'block' });
    edit(root, () => JSON.stringify(settings));
    expect(hooksOf(root).filter(({ kit }) => !kit)).toMatchObject([
      { text: expect.stringContaining('pre-compact') as string },
    ]);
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
    ['a field added', '"timeout": 10', '"timeout": 10, "statusMessage": "a"'],
    ['a value changed', '"timeout": 10', '"timeout": 11'],
    ['another program', '"command": "node"', '"command": "./node"'],
    ['another matcher', '"matcher": "Bash"', '"matcher": "Bas"'],
    ['another event', '"PreToolUse"', '"UserPromptSubmit"'],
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
    writeFileSync(path.join(root, CONFIG), '{}');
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

describe('a hook in the exact form of the kit’s, with this version’s script beside it', () => {
  const LOCAL = '.claude/settings.local.json';
  const OTHER = '// harmless marker\n';

  async function genuine(): Promise<{ settings: string; script: string }> {
    const root = await installed();
    const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
    return { settings: read(SETTINGS), script: read(GUARD) };
  }

  const scriptsNamed = (root: string): (string | number | null)[][] =>
    inspected(root)
      .findings.filter(({ id, kind }) => ['other-kit-script', 'node-program'].includes(id) && kind === 'runs')
      .map(({ file, line }) => [file, line]);

  it('is not the kit’s in personal settings, where the kit writes none', async () => {
    const { settings, script } = await genuine();
    expect(isKits(realTemp({ [LOCAL]: settings, [GUARD]: script }))).toBe(false);
    expect(isKits(realTemp({ [SETTINGS]: settings, [LOCAL]: '{}', [GUARD]: script }))).toBe(true);
  });

  it('is not the kit’s while the script differs in any other folder, and that one is named', async () => {
    const { settings, script } = await genuine();
    const files = { [SETTINGS]: settings, [GUARD]: script };
    const same = realTemp({ ...files, [`a/b/${GUARD}`]: script });
    expect([isKits(same), scriptsNamed(same)]).toEqual([true, []]);
    const other = realTemp({ ...files, [`a/b/${GUARD}`]: OTHER });
    expect([isKits(other), scriptsNamed(other)]).toEqual([false, [[`a/b/${GUARD}`, null]]]);
  });

  it.skipIf(!canSymlink())(
    'is not the kit’s while another folder has a script that is not checked',
    async () => {
      const { settings, script } = await genuine();
      const root = realTemp({ [SETTINGS]: settings, [GUARD]: script, 'a/.claude/x': '' });
      symlinkSync(realTemp({ 'x.mjs': '' }), path.join(root, 'a', '.claude', 'hooks'), 'dir');
      expect([isKits(root), scriptsNamed(root)]).toEqual([false, []]);
      expect(
        inspectView(root)
          .notChecked()
          .map(({ file }) => file),
      ).toEqual(['a/.claude/hooks']);
    },
  );

  it.each([
    ['its own file', { [SETTINGS]: 'CLAUDE_PROJECT_DIR' }],
    ['the personal settings beside it', { [LOCAL]: 'CLAUDE_PROJECT_DIR' }],
    ['other letters', { [LOCAL]: 'Claude_Project_Dir' }],
  ])('is not the kit’s where the project folder is set, in %s', async (_name, sets) => {
    const { settings, script } = await genuine();
    const { hooks } = JSON.parse(settings) as Settings;
    const withEnv = (name: string | undefined, more: object): string =>
      JSON.stringify({ ...(name === undefined ? {} : { env: { [name]: 'elsewhere' } }), ...more });
    const names: Partial<Record<string, string>> = sets;
    const at = (prefix: string): Record<string, string> => ({
      [prefix + SETTINGS]: withEnv(names[SETTINGS], { hooks }),
      [prefix + LOCAL]: withEnv(names[LOCAL], {}),
      [prefix + GUARD]: script,
    });
    expect(isKits(realTemp(at('')))).toBe(false);
    const below = { [`a/${SETTINGS}`]: settings, [`a/${GUARD}`]: script };
    expect(isKits(realTemp({ [LOCAL]: withEnv('CLAUDE_PROJECT_DIR', {}), ...below }))).toBe(false);
    expect(isKits(realTemp(below))).toBe(true);
  });

  it.each(['node.exe', 'NODE.Cmd', 'a/b/node.com', 'node_modules/x/node.bat'])(
    'is not the kit’s while the project holds %s, which is named',
    async (program) => {
      const { settings, script } = await genuine();
      const root = realTemp({ [SETTINGS]: settings, [GUARD]: script, [program]: '' });
      expect([isKits(root), scriptsNamed(root)]).toEqual([false, [[program, null]]]);
    },
  );

  it('is the kit’s beside files that only look like a Windows program', async () => {
    const { settings, script } = await genuine();
    const others = { node: '', 'node.exe.txt': '', 'mynode.exe': '', 'node.exe/x': '', 'a/node.md': '' };
    const root = realTemp({ [SETTINGS]: settings, [GUARD]: script, ...others });
    expect([isKits(root), scriptsNamed(root)]).toEqual([true, []]);
  });
});

describe("the commands that the folder gives the kit's own hooks", () => {
  const options = {
    'stop-check': { 'checks.stop': ['npm', 'test'] },
    'format-on-edit': {
      commands: [['node', 'a.mjs'], ['true']],
      formatters: ['prettier'],
      linters: ['eslint'],
    },
  };
  const commandsOf = (root: string): unknown[] =>
    inspected(root)
      .findings.filter(({ id }) => id === 'kit-config-command')
      .map(({ text, kit }) => [text, kit]);

  it('are listed, and are never the kit’s', async () => {
    const root = await installed();
    writeFileSync(path.join(root, CONFIG), JSON.stringify({ options }));
    const all = ['npm test', 'node a.mjs', 'true', 'prettier', 'eslint'].map((text) => [text, false]);
    expect(commandsOf(root)).toEqual(all);
  });

  it('are listed for every folder, wherever the hook and its script are', async () => {
    const root = await installed();
    const script = readFileSync(path.join(root, GUARD), 'utf8');
    const below = { [`a/${CONFIG}`]: JSON.stringify({ options }) };
    expect(commandsOf(realTemp({ [GUARD]: script, ...below }))).toHaveLength(5);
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
