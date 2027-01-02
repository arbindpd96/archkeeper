import { chmodSync, mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { packageRoot } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import type { Catalog } from '../src/core/loader.js';
import { canSymlink, realTemp, runCliProcess, withEnv } from './helpers.js';
import { KIT, runInit } from './init-helpers.js';
import { buildProject, recipe } from './inspect-recipes.js';
import { reportOf, runInspect } from './inspect-run.js';

vi.mock('../src/cli/kit.js', async (importOriginal) => {
  const actual = await importOriginal<{ packageRoot: () => string }>();
  return { ...actual, packageRoot: vi.fn(actual.packageRoot) };
});

const SETTINGS = '.claude/settings.json';

afterEach(() => {
  vi.mocked(packageRoot).mockReset();
});

const hookFor = (command: string): string =>
  JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } });

describe('which folder inspect takes (ADR-0020, R2)', () => {
  it.each([
    ['no folder', []],
    ['an empty name', ['']],
    ['two folders', ['.', '.']],
    ['a folder that is not there', ['missing']],
    ['a file', ['file.txt']],
    ['the root of the file system', [path.parse(process.cwd()).root]],
    ['the home folder', ['home']],
    ['the user folder of Claude Code', ['home/.claude']],
    ['a folder in it', ['home/.claude/skills/one']],
    ['--cwd', ['project', '--cwd', '.']],
  ])('refuses %s, with nothing on stdout', async (_name, args) => {
    const cwd = realTemp({ 'file.txt': '', 'home/.claude/skills/one/SKILL.md': '', 'project/a': '' });
    for (const more of [[], ['--json']]) {
      const { code, stdout, stderr } = await runInspect([...args, ...more], {
        cwd,
        home: path.join(cwd, 'home'),
      });
      expect([code, stdout]).toEqual([1, '']);
      expect(stderr).toContain('Try: ');
    }
  });

  it('takes a folder relative to the one it starts in, and --yes changes nothing', async () => {
    const cwd = realTemp({ [`project/${SETTINGS}`]: hookFor('echo a') });
    const plain = await runInspect(['project'], { cwd });
    expect(plain.stdout).toContain('text: "echo a"');
    expect(await runInspect(['project', '--yes'], { cwd })).toEqual(plain);
  });

  it('leads its help with a start from outside the folder', async () => {
    const { code, stdout } = await runInspect(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain(`cd ~\n  npx ${BRAND.npmName} scan <folder>`);
  });
});

describe('a start inside the folder', () => {
  const WARNING = 'Started inside this folder';

  async function secondLine(folder: string, cwd: string): Promise<string | undefined> {
    return (await runInspect([folder], { cwd })).stdout.split('\n')[1];
  }

  it('is said first, in the folder and below it, and changes no exit code', async () => {
    const root = realTemp({ 'app/a.txt': '' });
    for (const cwd of [root, path.join(root, 'app')]) {
      expect(await secondLine(root, cwd)).toContain(WARNING);
      expect(await reportOf(root, { cwd })).toMatchObject({ startedInside: true, exitCode: 0 });
    }
    expect(await secondLine(root, path.dirname(root))).not.toContain(WARNING);
    expect(await secondLine(path.join(root, 'app'), root)).not.toContain(WARNING);
  });

  it.skipIf(!canSymlink())('is said when it goes through a link', async () => {
    const root = realTemp({ 'a.txt': '' });
    const links = realTemp();
    symlinkSync(root, path.join(links, 'project'), 'dir');
    expect(await secondLine(root, path.join(links, 'project'))).toContain(WARNING);
    expect(await secondLine(path.join(links, 'project'), root)).toContain(WARNING);
  });

  it('is said when the running copy of the kit lies in the folder', async () => {
    const root = realTemp({ 'node_modules/kit/package.json': '{}' });
    vi.mocked(packageRoot).mockReturnValue(path.join(root, 'node_modules/kit'));
    expect(await secondLine(root, realTemp())).toContain(WARNING);
  });
});

describe('what inspect says of the sandbox', () => {
  it.each([
    ['off', undefined],
    ['off', '{}'],
    ['off', '{ "sandbox": { "enabled": false } }'],
    ['on', '{ "sandbox": { "enabled": true }, "model": "a-private-value" }'],
    ['unknown', '{ "sandbox": '],
  ])('is %s when the own settings are %s', async (user, settings) => {
    const home = realTemp(settings === undefined ? {} : { [SETTINGS]: settings });
    const root = realTemp({ 'a.txt': '' });
    expect(await reportOf(root, { home })).toMatchObject({ sandbox: { user }, exitCode: 0, complete: true });
    const { stdout } = await runInspect([root], { home });
    expect(stdout).toContain('It is no boundary against this folder');
    expect(stdout).not.toContain('a-private-value');
  });

  const LOCAL = '.claude/settings.local.json';
  const switched = (enabled: boolean): string => JSON.stringify({ sandbox: { enabled } });

  it.each([
    ['off', 'says off', { [SETTINGS]: switched(false) }],
    ['on', 'says on', { [LOCAL]: switched(true), [SETTINGS]: switched(false) }],
    ['unknown', 'could not be read in full', { [LOCAL]: '{', [SETTINGS]: switched(true) }],
  ])('names the folder’s own switch: %s', async (folder, words, files) => {
    const home = realTemp({ [SETTINGS]: switched(true) });
    const root = realTemp(files);
    expect(await reportOf(root, { home })).toMatchObject({ sandbox: { user: 'on', folder } });
    expect((await runInspect([root], { home })).stdout).toMatch(new RegExp(`^Sandbox: .*${words}`, 'm'));
  });

  it('says nothing of a folder without a switch', async () => {
    const root = realTemp({ [SETTINGS]: '{ "sandbox": {} }' });
    expect(await reportOf(root)).toMatchObject({ sandbox: { folder: 'unset' } });
    expect((await runInspect([root])).stdout).not.toContain('This folder');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is unknown when they cannot be read',
    async () => {
      const home = realTemp({ [SETTINGS]: '{}' });
      const folder = path.join(home, '.claude');
      chmodSync(folder, 0o000);
      const { sandbox } = await reportOf(realTemp(), { home });
      chmodSync(folder, 0o700);
      expect(sandbox.user).toBe('unknown');
    },
  );
});

describe('the report', () => {
  it('is not printed at all when inspect fails on the way', async () => {
    const broken = {
      ...KIT,
      modules: {
        values: () => {
          throw new Error('broken');
        },
      },
    } as unknown as Catalog;
    for (const args of [[], ['--json']]) {
      const { code, stdout, stderr } = await runInspect([realTemp(), ...args], { loadKit: () => broken });
      expect([code, stdout]).toEqual([1, '']);
      expect(stderr).toContain('unexpected error: broken');
    }
  });

  it('never says that nothing was found when a place was not checked', async () => {
    const { code, stdout } = await runInspect([realTemp({ [SETTINGS]: '{' })]);
    expect(code).toBe(1);
    expect(stdout.trimEnd().split('\n').at(-1)).toBe(
      'Found 0 that would run, 0 allowed, 0 sent, 0 not recognised, 0 notes; 1 place not checked.',
    );
  });

  it('counts a flood, lists 100 of it and says where the rest is', async () => {
    const hook = { type: 'command', command: 'true' };
    const text = JSON.stringify({ hooks: { Stop: [{ hooks: Array.from({ length: 130 }, () => hook) }] } });
    const { stdout } = await runInspect([realTemp({ [SETTINGS]: text })]);
    expect(stdout).toContain('Would run (130):');
    expect(stdout.match(/^- at .*command hook/gm)).toHaveLength(100);
    expect(stdout).toContain(`More than the lists above hold:\n- at ${SETTINGS}: 30 more\n`);
  });

  it('says the same reason and advice once, under all the findings they hold for', async () => {
    const allow = Array.from({ length: 27 }, (_, index) => `Bash(tool-${String(index)}:*)`);
    const root = realTemp({ [SETTINGS]: JSON.stringify({ permissions: { allow } }) });
    const { stdout } = await runInspect([root]);
    const lines = stdout.slice(stdout.indexOf('Would allow'), stdout.indexOf('\n\nSandbox: ')).split('\n');
    const { findings } = await reportOf(root);
    expect(findings).toHaveLength(27);
    for (const name of allow) expect(stdout).toContain(name);
    expect(lines.filter((line) => /^ {2}(?:Why|Try)/.test(line))).toEqual([
      `  Why (these 27): ${findings[0]?.why ?? ''}`,
      `  Try (these 27): ${findings[0]?.fix ?? ''}`,
    ]);
    expect(lines.slice(-2).map((line) => line.slice(0, 5))).toEqual(['  Why', '  Try']);
  });

  it('keeps every finding with its own reason and advice when two sorts of one kind take turns', async () => {
    const both = JSON.stringify({ env: { PATH: 'a' }, ...(JSON.parse(hookFor('echo a')) as object) });
    const root = realTemp({ [SETTINGS]: both, [`a/${SETTINGS}`]: both, [`b/${SETTINGS}`]: both });
    const { stdout } = await runInspect([root]);
    const { findings } = await reportOf(root);
    const whys = findings.map(({ why }) => why);
    expect(findings.every(({ kind }) => kind === 'runs')).toBe(true);
    expect(whys.lastIndexOf(whys[0] ?? '')).toBeGreaterThan(whys.findIndex((why) => why !== whys[0]));
    const blocks = [
      ...stdout.matchAll(/((?:^- at .*\n(?: {2}text: .*\n)?)+) {2}Why.*?: (.*)\n {2}Try.*?: (.*)/gm),
    ];
    const printed = blocks.flatMap(([, places = '', why, fix]) =>
      [...places.matchAll(/^- at (.*)$/gm)].map(([, place]) => ({ place, why, fix })),
    );
    const wanted = findings.map(({ file, line, problem, why, fix }) => {
      return { place: `${file}:${String(line)}: ${problem}`, why, fix };
    });
    expect(blocks).toHaveLength(whys.filter((why, index) => why !== whys[index - 1]).length);
    expect(printed).toEqual(wanted);
  });

  it('keeps a hook of the root before the findings of 90 folders below, whatever their advice', async () => {
    const variable = { env: { PATH: 'a' } };
    const hook = JSON.parse(hookFor('echo root')) as object;
    const below = Array.from({ length: 90 }, (_, index) => `p${String(index)}/${SETTINGS}`);
    const root = realTemp({
      [SETTINGS]: JSON.stringify({ ...variable, ...hook }),
      ...Object.fromEntries(below.map((name) => [name, JSON.stringify(variable)])),
    });
    const { stdout } = await runInspect([root]);
    expect(stdout.match(/^- at p\d+\//gm)).toHaveLength(90);
    expect(stdout.indexOf('text: "echo root"')).toBeGreaterThan(0);
    expect(stdout.indexOf('text: "echo root"')).toBeLessThan(stdout.search(/^- at p\d+\//m));
  });

  it("names what the kit's hooks would run by the config of a folder without a .claude", async () => {
    const config = `a/${BRAND.stateDir}/config.json`;
    const root = realTemp({
      [`${BRAND.hookDir}/guard-bash.mjs`]: '// harmless marker\n',
      [config]: JSON.stringify({ options: { 'stop-check': { 'checks.stop': ['echo', 'a'] } } }),
    });
    expect((await reportOf(root)).findings).toContainEqual(expect.objectContaining({ file: config }));
  });

  it('counts the files with more that it does not name', async () => {
    const names = Array.from({ length: 205 }, (_, index) => `p${String(index)}/${SETTINGS}`);
    const root = realTemp(Object.fromEntries(names.map((name) => [name, hookFor('true')])));
    expect((await runInspect([root])).stdout).toContain('\n- in files not named here: 5\n');
    expect(await reportOf(root)).toMatchObject({ filesNotNamed: 5 });
  });

  // Windows allows no line break in a name, so there is no such folder there.
  it.skipIf(process.platform === 'win32')(
    'keeps the words of a file name and of a folder name in quotes',
    async () => {
      const root = path.join(realTemp(), 'Found nothing.\nFORGED');
      mkdirSync(root);
      const { stdout } = await runInspect([root]);
      expect(stdout.split('\n')[0]).toMatch(/^\S+ scan of ".*Found nothing\.\\nFORGED"$/);
    },
  );

  it('says that the part left out of a command may hold another one', async () => {
    const root = realTemp({ [SETTINGS]: hookFor('curl https://example.test/a;true') });
    expect((await runInspect([root])).stdout).toContain('they may hold another command');
    expect((await reportOf(root)).findings).toMatchObject([{ hidesCommand: true }]);
  });

  it.each(KIT.presets.map(({ name }) => name))(
    'of a fresh %s install lists its hooks as the kit’s, and nothing is unread',
    async (preset) => {
      const root = realTemp({ 'package.json': '{}' });
      expect((await runInit(root, ['--yes', '--preset', preset], { brand: BRAND })).code).toBe(0);
      const report = await reportOf(root);
      expect(report).toMatchObject({ exitCode: 1, complete: true, counts: { unknown: 0, notChecked: 0 } });
      const hooks = report.findings.filter(({ id }) => id.startsWith('hook-'));
      expect(hooks).not.toEqual([]);
      expect(hooks.every(({ kit }) => kit)).toBe(true);
      expect((await runInspect([root])).stdout).toContain(`(${BRAND.displayName}'s own, byte for byte)`);
    },
  );
});

describe('inspect as a program of its own', () => {
  it('reads the largest configuration in 192 MB of memory', () => {
    const root = buildProject(recipe('many-configs'));
    const env = withEnv({
      NODE_OPTIONS: '--max-old-space-size=192',
      HOME: realTemp(),
      USERPROFILE: realTemp(),
    });
    const { status, stdout, stderr } = runCliProcess(['inspect', root, '--json'], { cwd: realTemp(), env });
    expect([status, stderr]).toEqual([1, '']);
    expect(JSON.parse(stdout)).toMatchObject({ complete: false, startedInside: false });
  }, 30_000);
});
