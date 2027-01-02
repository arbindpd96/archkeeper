import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from 'commander';
import { Lexer } from 'marked';
import { build, type Rolldown } from 'tsdown';
import { describe, expect, it } from 'vitest';
import {
  eachLicenseCommentOnce,
  noBudgetComments,
  noDemoFields,
  noSchemaDescriptions,
  onlyMarkedLexer,
  onlyReachedCommander,
} from '../scripts/trim-bundle.mjs';
import { COMMANDS } from '../src/cli/commands.js';
import { REPO_ROOT, tempDir } from './helpers.js';

/** Bundles one source file with a plugin, and returns the path of the bundle. */
async function bundled(entry: string, plugin: Rolldown.Plugin): Promise<string> {
  const outDir = tempDir();
  await build({
    ...{ entry: { out: entry }, outDir, cwd: REPO_ROOT, config: false, logLevel: 'silent' },
    ...{ format: 'esm', platform: 'node', dts: false, plugins: [plugin], deps: { onlyBundle: false } },
  });
  return path.join(outDir, 'out.mjs');
}

describe('the schemas that the CLI bundles', () => {
  it('drop the description of a field and nothing else', async () => {
    const entry = path.join(REPO_ROOT, 'src/core/manifest-schema.ts');
    const program = readFileSync(await bundled(entry, noSchemaDescriptions()), 'utf8');
    expect(program).not.toContain('Options users set in the project config');
    expect(program).toContain('use kebab-case: lowercase letters, digits, single hyphens');
    expect(program).toContain('stay under the 10,000-character hook output limit');
    const count = (text: string): number => text.match(/\b(?:described|listOf)\(/g)?.length ?? 0;
    const whole = readFileSync(await bundled(entry, { name: 'nothing' }), 'utf8');
    expect(count(program)).toBe(count(whole));
  });
});

describe('what only a maintainer reads, which the CLI does not bundle', () => {
  it('leaves the demo fields out of the table of commands, and keeps each name and summary', async () => {
    const file = await bundled(path.join(REPO_ROOT, 'src/cli/commands.ts'), noDemoFields());
    const small = (await import(pathToFileURL(file).href)) as { COMMANDS: readonly object[] };
    expect(COMMANDS.some(({ demo }) => demo !== undefined)).toBe(true);
    expect(COMMANDS.some(({ internal }) => internal === true)).toBe(true);
    expect(small.COMMANDS).toEqual(COMMANDS.map(({ name, was, summary }) => ({ name, was, summary })));
    expect(small.COMMANDS.filter((command) => 'demo' in command || 'internal' in command)).toEqual([]);
  });

  it('leaves the comments out of budgets.json, and keeps each number', async () => {
    const budgets = path.join(REPO_ROOT, 'budgets.json');
    const entry = path.join(tempDir(), 'entry.mjs');
    const from = `${JSON.stringify(budgets)} with { type: 'json' }`;
    writeFileSync(entry, `import budgets from ${from};\nexport default budgets;\n`);
    const file = await bundled(entry, noBudgetComments());
    const small = (await import(pathToFileURL(file).href)) as { default: unknown };
    const whole = readFileSync(budgets, 'utf8');
    const numbers: unknown = JSON.parse(whole, (key, value: unknown) =>
      key === '$comment' ? undefined : value,
    );
    expect(whole).toContain('$comment');
    expect(readFileSync(file, 'utf8')).not.toContain('$comment');
    expect(small.default).toEqual(numbers);
  });
});

describe('the license comments that the CLI bundles', () => {
  it('stand once each, and the code below each stays', async () => {
    const folder = tempDir();
    const comment = '/*!\n* Copyright (c) Somebody\n*/';
    writeFileSync(path.join(folder, 'a.mjs'), `${comment}\nexport const a = 1;\n`);
    writeFileSync(path.join(folder, 'b.mjs'), `${comment}\nexport const b = 2;\n`);
    const entry = path.join(folder, 'entry.mjs');
    writeFileSync(entry, "export { a } from './a.mjs';\nexport { b } from './b.mjs';\n");
    const whole = readFileSync(await bundled(entry, { name: 'nothing' }), 'utf8');
    const program = readFileSync(await bundled(entry, eachLicenseCommentOnce()), 'utf8');
    expect(whole.split(comment)).toHaveLength(3);
    expect(program.split(comment)).toHaveLength(2);
    const second = whole.lastIndexOf(comment);
    const withoutSecond = whole.slice(0, second) + whole.slice(second + comment.length);
    expect(program.replaceAll(/\s+/g, ' ')).toBe(withoutSecond.replaceAll(/\s+/g, ' '));
  });
});

/** Bundles commander with what the kit never reaches left out, and returns the bundle's path and its Command. */
async function smallCommander(): Promise<{ file: string; Command: typeof Command }> {
  const entry = path.join(tempDir(), 'entry.mjs');
  const commander = path.join(REPO_ROOT, 'node_modules/commander/index.js');
  writeFileSync(entry, `export { Command } from ${JSON.stringify(commander)};\n`);
  const file = await bundled(entry, onlyReachedCommander());
  const small = (await import(pathToFileURL(file).href)) as { Command: typeof Command };
  return { file, Command: small.Command };
}

describe('the commander that the CLI bundles', () => {
  it('runs a command as an action, and cannot start one as a program of its own', async () => {
    const small = await smallCommander();
    const greeted: string[] = [];
    const program = new small.Command().exitOverride();
    program.command('greet <name>').action((name: string) => {
      greeted.push(name);
    });
    program.command('own', 'a program of its own');
    program.parse(['greet', 'Ada'], { from: 'user' });
    expect(greeted).toEqual(['Ada']);
    expect(() => program.parse(['own'], { from: 'user' })).toThrow('own would run as a program of its own');
    expect(readFileSync(small.file, 'utf8')).not.toContain('incrementNodeInspectorPort');
  });

  it('fails the build when commander is laid out differently', async () => {
    const folder = path.join(tempDir(), 'node_modules/commander/lib');
    const entry = path.join(folder, 'command.js');
    mkdirSync(folder, { recursive: true });
    writeFileSync(entry, 'export class Command {}\n');
    await expect(bundled(entry, onlyReachedCommander())).rejects.toThrow('laid out differently');
  });
});

describe('the marked that the CLI bundles', () => {
  const texts = ['README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'docs/architecture.md', 'docs/guards.md'];

  it('lexes as the whole library does, and cannot render', async () => {
    const entry = path.join(tempDir(), 'entry.mjs');
    const marked = path.join(REPO_ROOT, 'node_modules/marked/lib/marked.esm.js');
    writeFileSync(entry, `export { Lexer } from ${JSON.stringify(marked)};\n`);
    const file = await bundled(entry, onlyMarkedLexer());
    const small = (await import(pathToFileURL(file).href)) as { Lexer: typeof Lexer };
    for (const name of texts) {
      const text = readFileSync(path.join(REPO_ROOT, name), 'utf8');
      const lex = (Lexer_: typeof Lexer): string => JSON.stringify(new Lexer_({ gfm: false }).lex(text));
      expect(lex(small.Lexer), name).toBe(lex(Lexer));
    }
    expect(readFileSync(file, 'utf8')).not.toMatch(/class _?(?:Renderer|Parser|Marked)\b/);
  });

  it('fails the build when marked is laid out differently', async () => {
    const folder = path.join(tempDir(), 'node_modules/marked/lib');
    const entry = path.join(folder, 'marked.esm.js');
    mkdirSync(folder, { recursive: true });
    writeFileSync(entry, 'export class Lexer {}\n');
    await expect(bundled(entry, onlyMarkedLexer())).rejects.toThrow('laid out differently');
  });
});
