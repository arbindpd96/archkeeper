import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import formatterRules from 'eslint-config-prettier';
import * as prettier from 'prettier';
import { parse } from 'smol-toml';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { canSymlink, fixtureCopy, REPO_ROOT, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runDoctor, runInit, runModules, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import {
  ALL,
  created,
  ESLINT,
  leftAlone,
  packageWith,
  project,
  PY,
  RUFF,
  TARGETS,
  TS,
} from './lint-helpers.js';
import { changesIn, configure, edit, LOCK, read, reportOf } from './update-helpers.js';

const JS = { 'package.json': '{ "name": "app" }\n' };
const isRoot = process.getuid?.() === 0;

async function initialisedFrom(files: Record<string, string>, ...args: string[]): Promise<string> {
  const dir = project(files);
  expect((await runInit(dir, ['--yes', ...args])).code).toBe(0);
  return dir;
}

/** ESLint on a project with the config init created, its packages taken from this repository. */
function eslintIn(dir: string): ESLint {
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  return new ESLint({ cwd: dir });
}

async function reported(eslint: ESLint, filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map(({ ruleId }) => ruleId);
}

const BRANCHES = Array.from({ length: 16 }, (_, at) => `  if (n === ${String(at)}) return ${String(at)};`);
const TANGLED = `export function f(n) {\n${BRANCHES.join('\n')}\n  return n;\n}\n`;

describe('the linter configs init creates', () => {
  it.each([
    ['ts-app', ['eslint.config.js']],
    ['py-app', []],
    ['mixed', ['eslint.config.js']],
  ])(
    'in %s without its own config give this golden tree, and a second init changes nothing',
    async (name, gone) => {
      const { dir } = fixtureCopy(name);
      for (const file of gone) rmSync(path.join(dir, file));
      if (name !== 'ts-app') {
        edit(dir, 'pyproject.toml', (text) =>
          text.replace(', "ruff>=0.9"', '').replace('[tool.ruff]\nline-length = 100\n', ''),
        );
      }
      expect((await runInit(dir, ['--yes'])).code).toBe(0);
      const { files } = JSON.parse(read(dir, LOCK)) as { files: Record<string, { strategy: string }> };
      const tree = Object.entries(files).map(([file, { strategy }]) => `${strategy.padEnd(11)}  ${file}\n`);
      const configs = created(dir).map((file) => `=== ${file}\n${read(dir, file)}`);
      await expect([...tree, '\n', ...configs].join('')).toMatchFileSnapshot(
        `__snapshots__/golden/${name}-no-linter.medium.txt`,
      );
      const before = projectText(dir);
      expect((await runInit(dir, ['--yes'])).stdout).toContain('Nothing to change');
      expect(projectText(dir)).toBe(before);
    },
  );

  it('come with medium and full only, and not with the option lint set to false', async () => {
    const dir = await initialisedFrom(ALL, '--preset', 'small');
    expect(created(dir)).toEqual([]);
    configure(dir, { options: { 'typescript-rules': { lint: false } } });
    await runInit(dir, ['--yes', '--preset', 'full']);
    expect(created(dir)).toEqual([RUFF]);
  });

  it('are ESLint settings that load, report what the rules say and leave layout to a formatter', async () => {
    const dir = await initialisedFrom(TS);
    const eslint = eslintIn(dir);
    const typed = 'const b = 1;\nexport function g(a: any) {\n  try {\n    g(a);\n  } catch {}\n}\n';
    expect(await reported(eslint, 'a.ts', typed)).toEqual(['@typescript-eslint/no-unused-vars', 'no-empty']);
    expect(await reported(eslint, 'a.js', `console.log(process.argv);\n${TANGLED}`)).toEqual(['complexity']);
    expect(await reported(eslint, 'a.jsx', 'export const a = <p>x</p>;\n')).toEqual([]);
    expect(await eslint.isPathIgnored(`${TEST_BRAND.hookDir}/guard-bash.mjs`)).toBe(true);
    for (const file of ['a.ts', 'a.js']) {
      const { rules } = (await eslint.calculateConfigForFile(file)) as { rules: Record<string, unknown[]> };
      const on = Object.keys(rules).filter((rule) => rules[rule]?.[0] !== 0);
      // It reports a forgotten semicolon, a bug that Prettier's output cannot hold, not a layout.
      const layout = on.filter((rule) => rule !== 'no-unexpected-multiline');
      expect(layout.filter((rule) => Object.hasOwn(formatterRules.rules, rule))).toEqual([]);
    }
  });

  // The repository has ESLint 10, which counts <Card /> as a use; to ESLint 9 it looks as if Card were unused, as here.
  it.each([TS, JS])(
    'accept a React component and an Express handler, not a forgotten variable',
    async (files) => {
      const eslint = eslintIn(await initialisedFrom(files));
      const component =
        'import Card from "./card";\nimport left from "./left";\nexport const App = () => <p />;\n';
      expect(await reported(eslint, 'app.jsx', component)).toEqual(['no-unused-vars']);
      const handler = 'export function handle(err, req, res, next) {\n  res.send("x");\n}\n';
      expect(await reported(eslint, 'app.js', handler)).toEqual([]);
    },
  );

  it('are ESLint settings that tsc skips with checkJs, where their packages are not installed', async () => {
    const file = path.join(await initialisedFrom(TS), ESLINT);
    const options = { allowJs: true, checkJs: true, noEmit: true, types: [], module: ts.ModuleKind.NodeNext };
    expect(ts.getPreEmitDiagnostics(ts.createProgram([file], options))).toEqual([]);
  });

  it('need no TypeScript package in a JavaScript project', async () => {
    const dir = await initialisedFrom(JS);
    expect(read(dir, ESLINT)).not.toMatch(/typescript|tsFiles/);
    expect(await reported(eslintIn(dir), 'a.js', TANGLED)).toEqual(['complexity']);
  });

  it('cover TypeScript where --stack ts names it and the root shows no language', async () => {
    const dir = project({ 'web/tsconfig.json': '{}\n' });
    const { stdout } = await runInit(dir, ['--yes', '--stack', 'ts']);
    expect(read(dir, ESLINT)).toContain('tseslint.configs.recommended');
    expect(stdout).toContain(': eslint, @eslint/js, typescript, typescript-eslint.');
  });

  it.each([TS, JS])('stay as they are under Prettier', async (files) => {
    const text = read(await initialisedFrom(files), ESLINT);
    expect(await prettier.format(text, { filepath: ESLINT })).toBe(text);
  });

  it('are Ruff settings that add two rules to its defaults', async () => {
    expect(parse(read(await initialisedFrom(PY), RUFF))).toEqual({
      lint: { 'extend-select': ['B904', 'C901'], mccabe: { 'max-complexity': 15 } },
    });
  });
});

describe('the packages a created config needs', () => {
  const step = (stdout: string): string[] => stdout.split('\n').filter((line) => line.includes('To use '));

  it('are named in the Next steps when the project lacks them', async () => {
    const { stdout } = await runInit(project(ALL), ['--yes']);
    expect(step(stdout)).toEqual([
      expect.stringContaining(
        `To use ${ESLINT}, add to your dev dependencies: eslint, @eslint/js, typescript-eslint.`,
      ),
      expect.stringContaining(`To use ${RUFF}, add to your dev dependencies: ruff.`),
    ]);
    const plain = await runInit(project(JS), ['--yes']);
    expect(step(plain.stdout)).toEqual([expect.stringMatching(/: eslint, @eslint\/js\.$/)]);
  });

  it('are not named once they are there', async () => {
    const devDependencies = { eslint: '^10.0.0', '@eslint/js': '^10.0.0' };
    const dir = project({ 'package.json': packageWith({ devDependencies }) });
    expect(step((await runInit(dir, ['--yes'])).stdout)).toEqual([]);
    expect(created(dir)).toEqual([ESLINT]);
  });
});

describe('a config that is not a plain file', () => {
  it.skipIf(!canSymlink()).each(['eslint.config.js', ESLINT, '.eslintrc'])(
    'such as %s as a link to nothing counts, and nothing is written through it',
    async (file) => {
      const dir = project(ALL);
      const outside = path.join(path.dirname(dir), 'outside.txt');
      symlinkSync(outside, path.join(dir, file));
      expect(await leftAlone(dir, ESLINT)).toContain(`\n${file} sets up ESLint`);
      expect(existsSync(outside)).toBe(false);
    },
  );

  it.each([ESLINT, RUFF, '.ruff.toml'])('such as a folder named %s counts', async (name) => {
    const dir = project(ALL);
    mkdirSync(path.join(dir, name));
    expect(await leftAlone(dir, name === ESLINT ? ESLINT : RUFF)).toContain(`\n${name} sets up `);
  });

  it.skipIf(!canSymlink())('such as a linked package.json may hold one', async () => {
    const dir = project(PY);
    writeFiles(path.dirname(dir), { 'real.json': packageWith({ eslintConfig: {} }) });
    symlinkSync('../real.json', path.join(dir, 'package.json'));
    const stdout = await leftAlone(dir, ESLINT, '--stack', 'ts,python');
    expect(stdout).toContain(
      `\npackage.json was not read and may set up ESLint, so the kit adds no ${ESLINT}.`,
    );
    expect(created(dir)).toEqual([RUFF]);
  });

  it.skipIf(process.platform === 'win32' || isRoot)('such as an unreadable file may hold one', async () => {
    const dir = project({ ...ALL, 'tox.ini': '[tox]\n' });
    chmodSync(path.join(dir, 'tox.ini'), 0o000);
    expect(await leftAlone(dir, RUFF)).toContain('\ntox.ini was not read and may set up Ruff');
    expect(created(dir)).toEqual([ESLINT]);
  });

  it.each([
    ['a very large file', `[project]\nname = "app"\n# ${'x'.repeat(1_048_576)}\n`],
    ['a broken file', '[project\n'],
  ])('such as %s may hold one', async (_name, text) => {
    const dir = project({ ...TS, 'pyproject.toml': text });
    expect(await leftAlone(dir, RUFF)).toContain('\npyproject.toml was not read and may set up Ruff');
    expect(created(dir)).toEqual([ESLINT]);
  });
});

describe('a created config later on', () => {
  const programs = { version: () => '99.0.0', selfTest: () => 0 };
  const changes = async (dir: string): Promise<string[]> =>
    changesIn(reportOf((await runUpdate(dir, ['--check', '--json'])).stdout));

  it('leaves update nothing to do, since a config alone does not mean the linter is installed', async () => {
    const dir = await initialisedFrom(ALL);
    expect(await changes(dir)).toEqual([]);
    expect(read(dir, 'AGENTS.md')).not.toContain('ruff check');
  });

  it('does not make modules list format-on-edit as on, which init left out', async () => {
    const { stdout } = await runModules(await initialisedFrom(ALL));
    expect(stdout).toMatch(/^ +off +format-on-edit .*Left out: /mu);
  });

  it('is written by the first update of a project set up before', async () => {
    const dir = await initialisedFrom(ALL);
    for (const file of TARGETS) rmSync(path.join(dir, file));
    edit(dir, LOCK, (text) => {
      const lock = JSON.parse(text) as { files: Record<string, unknown> };
      const files = Object.entries(lock.files).filter(([file]) => !TARGETS.includes(file));
      return JSON.stringify({ ...lock, files: Object.fromEntries(files) });
    });
    const { stdout } = await runUpdate(dir, ['--yes']);
    expect(created(dir)).toEqual(TARGETS);
    expect(stdout).toContain(`To use ${RUFF}, add to your dev dependencies: ruff.`);
  });

  it("keeps the user's edits through update and uninstall --force", async () => {
    const dir = await initialisedFrom(ALL);
    edit(dir, RUFF, (text) => `${text}# mine\n`);
    const mine = read(dir, RUFF);
    expect(await changes(dir)).toEqual([]);
    await runUpdate(dir, ['--yes']);
    expect(read(dir, RUFF)).toBe(mine);
    await runUninstall(dir, ['--yes', '--force']);
    expect(created(dir)).toEqual([RUFF]);
    expect(read(dir, RUFF)).toBe(mine);
  });

  it('is not touched once the user adds a config under another name', async () => {
    const dir = await initialisedFrom(ALL);
    writeFiles(dir, { 'eslint.config.js': 'export default [];\n' });
    expect(await changes(dir)).toEqual([]);
    expect(created(dir)).toEqual(TARGETS);
  });

  it("stays the kit's for init once the user edits it, and is not offered to them as a diff", async () => {
    const dir = await initialisedFrom(ALL);
    edit(dir, RUFF, (text) => `${text}# mine\n`);
    const { stdout } = await runInit(dir, ['--yes', '--verbose']);
    expect(stdout).toContain('Nothing to change');
    expect(stdout).not.toContain('sets up Ruff');
  });

  it('is reported by doctor when it is gone, and never comes back on its own', async () => {
    const dir = await initialisedFrom(ALL);
    rmSync(path.join(dir, ESLINT));
    expect((await runDoctor(dir, [], { programs })).stdout).toContain(ESLINT);
    await runUpdate(dir, ['--yes']);
    expect(created(dir)).toEqual([RUFF]);
    expect(await changes(dir)).toEqual([]);
    await runUpdate(dir, ['--restore', ESLINT, '--yes']);
    expect(created(dir)).toEqual(TARGETS);
  });

  it('goes with uninstall while it is as the kit wrote it', async () => {
    const dir = await initialisedFrom(ALL);
    await runUninstall(dir, ['--yes']);
    expect(created(dir)).toEqual([]);
  });

  it("is adopted, not left out, where the lock is gone and it is the kit's own", async () => {
    const dir = await initialisedFrom(ALL);
    rmSync(path.join(dir, LOCK));
    await runInit(dir, ['--yes']);
    const { files } = JSON.parse(read(dir, LOCK)) as { files: object };
    for (const file of TARGETS) expect(files).toHaveProperty([file]);
  });
});
