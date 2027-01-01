import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODE_INTELLIGENCE, pluginInstallLine } from '../src/core/code-intelligence.js';
import { LANGUAGE_NAMES } from '../src/core/stack-profile.js';
import { REPO_ROOT } from './helpers.js';

const HEADING = '### 4.4 Code intelligence plugins';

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

  it.each(Object.values(LANGUAGE_NAMES))('has one plugin for %s, which detection can find', (name) => {
    const found = CODE_INTELLIGENCE.filter(({ language }) => language.split(' and ').includes(name));

    expect(found).toHaveLength(1);
  });
});

describe('pluginInstallLine', () => {
  it('names the plugin and the official marketplace', () => {
    expect(pluginInstallLine({ plugin: 'typescript-lsp' })).toBe(
      '/plugin install typescript-lsp@claude-plugins-official',
    );
  });
});
