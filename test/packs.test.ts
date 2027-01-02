import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { alwaysOnContext } from '../scripts/context-rules.mjs';
import { ManifestError } from '../src/core/errors.js';
import { type KitModule, loadCatalog } from '../src/core/loader.js';
import { manifestRuleFinding } from '../src/core/manifest-rules.js';
import { splitFrontmatter } from '../src/core/memory-frontmatter.js';
import { memoryImportList } from '../src/core/memory-imports.js';
import { loadPack } from '../src/core/pack.js';
import { render } from '../src/core/render.js';
import { fixtureCopy } from './helpers.js';
import { initialisedProject, KIT, runDoctor, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { kitFiles, memoryReader, plainManifest, TEST_BRAND } from './kit-fixtures.js';
import { changesIn, configure, edit, kitWith, LOCK, read, reportOf } from './update-helpers.js';

const RULES = TEST_BRAND.rulesDir;
const [JAVASCRIPT, TYPESCRIPT, PYTHON] = ['javascript', 'typescript', 'python'].map(
  (name) => `${RULES}/${name}.md`,
) as [string, string, string];
const PACKS = [...KIT.modules.values()].filter((kit) => kit.pack !== undefined);
// A rule is read with every session that touches a matching file, so a long one has to earn it.
const MAX_RULE_TOKENS = 400;

/** Each rule file a pack renders for the test brand, by path. */
function rulesOf(pack: KitModule): [string, string][] {
  const tree = render([pack], { stack: ['ts', 'python'] }, TEST_BRAND);
  const rules = [...tree].filter(([file]) => file.startsWith(`${RULES}/`));
  return rules.map(([file, entries]) => [file, entries.map(({ content }) => content).join('')]);
}

const SHIPPED = PACKS.flatMap(rulesOf);

/** The globs a real YAML parser reads in a rule's frontmatter. */
function pathsOf(text: string): string[] {
  const fields = parse(splitFrontmatter(text).frontmatter ?? '') as Record<string, unknown>;
  expect(Object.keys(fields)).toEqual(['paths']);
  return fields.paths as string[];
}

const PACK = { description: 'A pack.', stack: ['python'], presets: ['full'] };
const RULE = { file: 'a.md', paths: ['**/*.py'] };

function loadWith(pack: object, body = '# A\n'): KitModule {
  const files = { 'packs/x/demo/pack.json': JSON.stringify(pack), 'packs/x/demo/rules/a.md': body };
  return loadPack('packs/x/demo', memoryReader(files));
}

function refusal(load: () => unknown): string {
  try {
    load();
  } catch (error) {
    if (error instanceof ManifestError) return error.message;
    throw error;
  }
  throw new Error('nothing was refused');
}

function installedRules(dir: string): string[] {
  return [JAVASCRIPT, TYPESCRIPT, PYTHON].filter((file) => existsSync(path.join(dir, file)));
}

describe('the shipped packs', () => {
  it('are two languages and four frameworks, in medium and full, and keep every manifest rule', () => {
    expect(PACKS.map(({ manifest }) => [manifest.id, manifest.presets])).toEqual([
      ['django-rules', ['medium', 'full']],
      ['fastapi-rules', ['medium', 'full']],
      ['nextjs-rules', ['medium', 'full']],
      ['python-rules', ['medium', 'full']],
      ['react-rules', ['medium', 'full']],
      ['typescript-rules', ['medium', 'full']],
    ]);
    for (const { manifest } of PACKS) expect(manifestRuleFinding(manifest)).toBeUndefined();
  });

  it.each(PACKS.map((pack) => [pack.manifest.id, pack] as const))(
    '%s renders its rules as its snapshot shows',
    async (id, pack) => {
      const text = rulesOf(pack).map(([file, content]) => `=== ${file}\n${content}`);
      await expect(text.join('')).toMatchFileSnapshot(`__snapshots__/packs/${id}.txt`);
    },
  );

  it.each([
    [JAVASCRIPT, ['src/a.js', 'b.mjs', 'web/c.tsx'], ['README.md', 'a.py', 'a.json']],
    [TYPESCRIPT, ['src/a.ts', 'b.mts', 'web/c.tsx'], ['src/a.js', 'README.md', 'a.py']],
    [PYTHON, ['src/app/a.py', 'b.pyi'], ['a.ts', 'pyproject.toml']],
  ])('%s carries paths a YAML parser reads, which match only its files', (file, inside, outside) => {
    const globs = pathsOf(new Map(SHIPPED).get(file) ?? '');
    const matches = (name: string): boolean => globs.some((glob) => path.matchesGlob(name, glob));
    expect(inside.filter((name) => !matches(name))).toEqual([]);
    expect(outside.filter(matches)).toEqual([]);
  });

  it.each(SHIPPED)('%s is short and imports nothing', (_file, text) => {
    const { body } = splitFrontmatter(text);
    expect(body.length / 4).toBeLessThan(MAX_RULE_TOKENS);
    expect(memoryImportList(body)).toEqual([]);
  });

  it.each(SHIPPED.flatMap(([file, text]) => [true, false].map((quote) => [file, quote, text] as const)))(
    '%s stays as it is under Prettier with singleQuote %s',
    async (file, singleQuote, text) => {
      expect(await prettier.format(text, { filepath: file, singleQuote })).toBe(text);
    },
  );
});

describe('loadPack', () => {
  it('writes a rule as literal text, with no template variable read in it', () => {
    const body = '# A\n\nWrite `style={{ color }}`, never `{{brand.slug}}`.\n';
    const [rendered] = rulesOf(loadWith({ ...PACK, rules: [RULE] }, body));
    expect(rendered?.[1].endsWith(`---\n\n${body}`)).toBe(true);
  });

  it.each(['hooks', 'permissions', 'files', 'mcpServers', 'options', 'commands'])(
    'refuses a pack that declares %s, since a pack only holds rules',
    (key) => {
      const message = refusal(() => loadWith({ ...PACK, rules: [RULE], [key]: [] }));
      expect(message).toContain(`packs/x/demo/pack.json: ${key}: is not a known key`);
    },
  );

  it.each([
    ['no paths', { file: 'a.md' }, 'rules[0].paths: is required'],
    ['an empty list of paths', { ...RULE, paths: [] }, 'rules[0].paths: needs at least 1 entry'],
    ['a glob for every file', { ...RULE, paths: ['**/*'] }, 'rules[0].paths[0]'],
    ['a glob that breaks out of its quotes', { ...RULE, paths: ['a"\nb: c'] }, 'rules[0].paths[0]'],
    ['a file outside its rules folder', { ...RULE, file: '../../a.md' }, 'rules[0].file'],
    ['a file that is not there', { ...RULE, file: 'b.md' }, 'packs/x/demo/rules/b.md, which does not exist'],
  ])('refuses a rule with %s', (_name, rule, problem) => {
    expect(refusal(() => loadWith({ ...PACK, rules: [rule] }))).toContain(problem);
  });

  it.each([
    '**/**',
    '**/{*,a}',
    '**/*{,.py}',
    '**/[a-z]*',
    '**/*[a-zA-Z0-9]',
    '**/*.{py',
    '**/*.{,py}',
    '!a.py',
  ])('refuses the glob %s, which may match every file or none', (glob) => {
    const load = (): KitModule => loadWith({ ...PACK, rules: [{ ...RULE, paths: [glob] }] });
    expect(refusal(load)).toContain('end in a file name or an extension');
  });

  it.each(['**/*.py', '**/*.{ts,tsx}', '**/*.test.ts', '**/Makefile', 'src/**/*.d.{ts,mts}'])(
    'accepts the glob %s',
    (glob) => {
      const [rendered] = rulesOf(loadWith({ ...PACK, rules: [{ ...RULE, paths: [glob] }] }));
      expect(pathsOf(rendered?.[1] ?? '')).toEqual([glob]);
    },
  );

  it('refuses a rule text with frontmatter of its own, which Claude Code would not read', () => {
    const load = (): KitModule => loadWith({ ...PACK, rules: [RULE] }, '---\npaths: x\n---\n');
    expect(refusal(load)).toContain('packs/x/demo/rules/a.md: line 1: starts with ---');
  });

  it('gives an id no module may have as well', () => {
    const files = memoryReader(kitFiles([plainManifest('demo-rules')]));
    const pack = loadWith({ ...PACK, rules: [RULE] });
    expect(refusal(() => loadCatalog(['demo-rules'], files, [pack]))).toContain('gives the id "demo-rules"');
  });
});

describe('packs in a project', () => {
  it.each([
    ['ts-app', [JAVASCRIPT, TYPESCRIPT]],
    ['py-app', [PYTHON]],
    ['mixed', [JAVASCRIPT, TYPESCRIPT, PYTHON]],
  ])('init gives %s the rules of its own languages, none of them always loaded', async (fixture, rules) => {
    const dir = await initialisedProject({ fixture });
    expect(installedRules(dir)).toEqual(rules);
    expect(alwaysOnContext(dir, 0).rules).toBe(0);
  });

  it('init does not list the pack of a language the project lacks, unless the user asked for it', async () => {
    const plain = await runInit(fixtureCopy('ts-app').dir, ['--yes']);
    expect(plain.stdout).not.toContain('python-rules');
    const asked = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--modules', '+python-rules']);
    expect(asked.stdout).toContain('Left out: python-rules (needs Python,');
  });

  it('small has none, and --modules leaves one out for good', async () => {
    const small = await initialisedProject({ fixture: 'mixed', args: ['--preset', 'small'] });
    expect(installedRules(small)).toEqual([]);
    const dir = await initialisedProject({ fixture: 'mixed', args: ['--modules=-typescript-rules'] });
    expect(installedRules(dir)).toEqual([PYTHON]);
    expect(changesIn(reportOf((await runUpdate(dir, ['--check', '--json'])).stdout))).toEqual([]);
  });

  it('update takes the rules of a pack the config turns off, and keeps one the user edited', async () => {
    const dir = await initialisedProject();
    edit(dir, JAVASCRIPT, (text) => `${text}\nMine.\n`);
    configure(dir, { modules: { add: [], remove: ['typescript-rules'] } });
    await runUpdate(dir, ['--yes']);
    expect(installedRules(dir)).toEqual([JAVASCRIPT]);
  });

  it('update writes a new rule text, and marks a conflict where the user edited the same place', async () => {
    const dir = await initialisedProject();
    edit(dir, JAVASCRIPT, (text) => `${text}\nMine.\n`);
    const more = (text: string): string => `${text}\nNew.\n`;
    const catalog = kitWith({
      'packs/languages/typescript/rules/javascript.md': more,
      'packs/languages/typescript/rules/typescript.md': more,
    });
    const { code } = await runUpdate(dir, ['--yes'], { catalog, version: '1.1.0' });
    expect(code).toBe(2);
    expect(read(dir, TYPESCRIPT)).toContain('\nNew.\n');
    expect(read(dir, JAVASCRIPT)).toMatch(
      /<<<<<<< yours\n(?:.*\n)*Mine\.\n(?:.*\n)*=======\n(?:.*\n)*New\.\n>>>>>>> /,
    );
    expect(existsSync(path.join(dir, `${JAVASCRIPT}${TEST_BRAND.sidecarSuffix}`))).toBe(false);
  });

  it('tells how to run the tests with little output, in the rules of each language', async () => {
    const dir = await initialisedProject({ fixture: 'mixed' });
    expect(read(dir, PYTHON)).toContain('Run the tests quietly first (`pytest -q`)');
    expect(read(dir, JAVASCRIPT)).toContain('(`vitest run --reporter=dot`, `jest --silent`)');
  });

  it('uninstall removes the rules and their folder, and keeps one the user edited', async () => {
    const clean = await initialisedProject({ fixture: 'mixed' });
    await runUninstall(clean, ['--yes']);
    expect(existsSync(path.join(clean, RULES))).toBe(false);
    const edited = await initialisedProject({ fixture: 'mixed' });
    edit(edited, PYTHON, (text) => `${text}\nMine.\n`);
    await runUninstall(edited, ['--yes']);
    expect(installedRules(edited)).toEqual([PYTHON]);
  });

  it('doctor reports a rule that is gone', async () => {
    const dir = await initialisedProject({ fixture: 'py-app' });
    const { files } = JSON.parse(readFileSync(path.join(dir, LOCK), 'utf8')) as { files: object };
    expect(files).toHaveProperty([PYTHON], expect.objectContaining({ strategy: 'owned' }));
    rmSync(path.join(dir, PYTHON));
    const programs = { version: () => '99.0.0', selfTest: () => 0 };
    expect((await runDoctor(dir, [], { programs })).stdout).toContain(PYTHON);
  });
});
