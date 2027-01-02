import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Lexer } from 'marked';
import { build, type Rolldown } from 'tsdown';
import { describe, expect, it } from 'vitest';
import { eachLicenseCommentOnce, noSchemaDescriptions, onlyMarkedLexer } from '../scripts/trim-bundle.mjs';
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
