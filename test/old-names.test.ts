import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { COMMANDS } from '../src/cli/commands.js';
import type { Programs } from '../src/cli/doctor-programs.js';
import { WORDS } from '../src/core/command-words.js';
import { fixtureCopy, REPO_ROOT, writeFiles } from './helpers.js';
import { type InitRan, runCommand, runInit } from './init-helpers.js';
import { runInspect } from './inspect-run.js';

const TOKENS = { a: { $type: 'number', $value: 1 } };
/** Each old way to write a command, the new one, and whether it runs where the kit is set up. */
const PAIRS: readonly (readonly [old: string, now: string, isSetUp: boolean])[] = [
  ['init --dry-run', 'setup --dry-run', false],
  ['init', 'setup', false],
  ['init --dry-run --modules +proof', 'setup --dry-run --parts +proof', false],
  [
    'init --dry-run --modules +proof,-knowledge',
    'setup --dry-run --modules +proof --parts -knowledge',
    false,
  ],
  ['doctor', 'check', false],
  ['doctor --strict', 'check --strict', true],
  ['doctor --badge', 'check --badge', true],
  ['uninstall --dry-run', 'remove --dry-run', true],
  ['uninstall', 'remove', true],
  ['modules', 'parts', true],
  ['modules enable proof --dry-run', 'parts on proof --dry-run', true],
  ['modules enable nope', 'parts on nope', true],
  ['modules disable knowledge --dry-run', 'parts off knowledge --dry-run', true],
  ['modules disable base', 'parts off base', true],
  ['tokens validate', 'design check', false],
  ['tokens validate', 'design check', true],
  ['tokens import export.json --dry-run', 'design import export.json --dry-run', true],
  ['tokens import export.json', 'design import export.json', true],
];
const PROGRAMS: Programs = { version: () => '24.15.0', selfTest: () => 0 };

async function project(isSetUp: boolean): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  if (isSetUp) await runInit(dir, ['--yes', '--preset', 'medium']);
  const tokens = isSetUp ? { 'docs/design/design.tokens.json': JSON.stringify(TOKENS) } : {};
  writeFiles(dir, { ...tokens, 'export.json': JSON.stringify({ ...TOKENS, b: TOKENS.a }) });
  return dir;
}

async function outcome(dir: string, line: string, more: readonly string[]): Promise<Partial<InitRan>> {
  const [command = '', ...args] = [...line.split(' '), ...more];
  const { code, stdout, stderr, asked } = await runCommand(command, dir, args, { programs: PROGRAMS });
  return { code, stdout, stderr, asked };
}

describe('an old name of a command', () => {
  it.each(PAIRS)('%s prints and returns what %s does (set up: %s)', async (old, now, isSetUp) => {
    const dir = await project(isSetUp);
    for (const more of [[], ['--json']]) {
      expect(await outcome(dir, old, more)).toEqual(await outcome(dir, now, more));
    }
  });

  it('does the same for the folder scan reads', async () => {
    const { dir } = fixtureCopy('ts-app');
    for (const more of [[], ['--json']]) {
      const ran = await runInspect([dir, ...more], {}, WORDS.scan);
      expect(ran.stderr).toBe('');
      expect(await runInspect([dir, ...more], {}, 'inspect')).toEqual(ran);
    }
  });

  it('stands in no help', async () => {
    const { dir } = fixtureCopy('ts-app');
    const main = (await runCommand('--help', dir, [], {})).stdout;
    for (const { name, was = [] } of COMMANDS) {
      const own = (await runCommand(name, dir, ['--help'], {})).stdout;
      expect(main).toContain(`\n  ${name} `);
      expect(own).toMatch(new RegExp(`^Usage: \\S+ ${name} `, 'u'));
      for (const old of was) {
        expect(`${main}${own}`).not.toMatch(
          new RegExp(`^ {2}${old}\\b|\\|${old}\\b|^Usage: \\S+ ${old}\\b`, 'mu'),
        );
      }
    }
    const design = (await runCommand('design', dir, ['--help'], {})).stdout;
    expect(design).toMatch(/^ {2}check /mu);
    expect(design).not.toContain('validate');
    expect((await runCommand('parts', dir, ['--help'], {})).stdout).not.toMatch(/\b(?:enable|disable)\b/u);
  });
});

describe('the registry', () => {
  it('has the words the texts use, and no old name twice or as a new one', () => {
    const names = COMMANDS.map(({ name }) => name);
    const old = COMMANDS.flatMap(({ was = [] }) => was);
    expect([...names].sort()).toEqual(Object.values(WORDS).sort());
    expect(new Set([...names, ...old]).size).toBe(names.length + old.length);
  });
});

const OLD_WORD =
  /(?<![\w/.-])(?:init|doctor|uninstall|inspect)(?![\w/-])|\b(?:modules (?:enable|disable)|tokens (?:validate|import))\b/u;
/** Texts that hold such a word for another program, or for the git command. */
const OTHER_PROGRAMS = /git init|specify init|specify program|plugin uninstall|too large to/u;
/** The type tags of the reports, and where the registry lists the old names. */
const WITH_TAGS = new Set(['report-schema.ts', 'commands.ts', 'spec-kit.ts']);
const TAGS = ['tokens validate', 'tokens import'];

/** Every string and template of a source file, each template with `…` for what it fills in. */
function textsOf(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const texts: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node)) texts.push(node.text);
    if (ts.isTemplateExpression(node)) {
      texts.push([node.head.text, ...node.templateSpans.map(({ literal }) => literal.text)].join('…'));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return texts;
}

function filesIn(folder: string, ending: string): string[] {
  return readdirSync(path.join(REPO_ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(ending) && !WITH_TAGS.has(path.basename(name)))
    .map((name) => path.join(REPO_ROOT, folder, name));
}

describe('the texts of the kit', () => {
  it('name no command by its old name', () => {
    const found = [...filesIn('src/cli', '.ts'), ...filesIn('src/core', '.ts')].flatMap((file) =>
      textsOf(file)
        .filter((text) => text.includes(' ') && !TAGS.includes(text))
        .filter((text) => OLD_WORD.test(text) && !OTHER_PROGRAMS.test(text))
        .map((text) => `${path.basename(file)}: ${text}`),
    );
    expect(found).toEqual([]);
  });

  it('give no old name to copy in a template', () => {
    const lines = ['modules', 'packs']
      .flatMap((folder) => filesIn(folder, '.md'))
      .flatMap((file) => readFileSync(file, 'utf8').split('\n'));
    const old = COMMANDS.flatMap(({ was = [] }) => was).join('|');
    const line = new RegExp(`\\{\\{brand\\.(?:npmName|binName)\\}\\} (?:${old})\\b`, 'u');
    expect(lines.filter((text) => line.test(text))).toEqual([]);
  });
});
