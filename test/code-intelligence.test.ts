import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODE_INTELLIGENCE, pluginInstallLine } from '../src/core/code-intelligence.js';
import { LANGUAGE_NAMES } from '../src/core/stack-profile.js';
import { REPO_ROOT } from './helpers.js';

const HEADING = '### 4.4 Code intelligence plugins';
/** What Claude Code's table calls a language that detection names otherwise. */
const OTHER_NAMES: ReadonlyMap<string, string> = new Map([['.NET', 'C#']]);
/** The languages detection finds and Claude Code has no plugin for. */
const WITHOUT_PLUGIN: readonly string[] = ['Zig'];

/** The rows of the reference's table, without its header. */
function referenceRows(): string[][] {
  const text = readFileSync(path.join(REPO_ROOT, 'docs/research/claude-code-reference.md'), 'utf8');
  const section = text.split(HEADING)[1]?.split(/^#{2,3} /m)[0] ?? '';
  const lines = section.split(/\r?\n/).filter((line) => line.startsWith('|'));
  return lines.slice(2).map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );
}

describe('CODE_INTELLIGENCE', () => {
  it('is the table of the reference', () => {
    const rows = CODE_INTELLIGENCE.map(({ language, plugin, binary, origin }) => [
      language,
      plugin,
      origin === '' ? binary : `${binary}, ${origin}`,
    ]);

    expect(rows).toEqual(referenceRows());
    expect(rows).toHaveLength(13);
  });

  const pluginsFor = (name: string): string[] =>
    CODE_INTELLIGENCE.filter(({ language }) =>
      language.split(' and ').includes(OTHER_NAMES.get(name) ?? name),
    ).map(({ plugin }) => plugin);
  const names = Object.values(LANGUAGE_NAMES);

  it.each(names.filter((name) => !WITHOUT_PLUGIN.includes(name)))(
    'has one plugin for %s, which detection can find',
    (name) => {
      expect(pluginsFor(name)).toHaveLength(1);
    },
  );

  it.each(WITHOUT_PLUGIN)('has none for %s, which detection can find', (name) => {
    expect(names).toContain(name);
    expect(pluginsFor(name)).toEqual([]);
  });

  it('has the plugin of C# for .NET', () => {
    expect(pluginsFor(LANGUAGE_NAMES.dotnet)).toEqual(['csharp-lsp']);
  });
});

describe('pluginInstallLine', () => {
  it('names the plugin and the official marketplace', () => {
    expect(pluginInstallLine({ plugin: 'typescript-lsp' })).toBe(
      '/plugin install typescript-lsp@claude-plugins-official',
    );
  });
});
