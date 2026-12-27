import { describe, expect, it } from 'vitest';
import { ManifestError } from '../src/core/errors.js';
import { loadCatalog } from '../src/core/loader.js';
import { kitFiles, type ManifestData, memoryReader, plainManifest, PRESETS } from './kit-fixtures.js';

function failure(run: () => unknown): ManifestError {
  try {
    run();
  } catch (error) {
    if (error instanceof ManifestError) return error;
    throw error;
  }
  throw new Error('no ManifestError was thrown');
}

describe('loadCatalog and retired files (#40)', () => {
  const presets = ['small', 'medium', 'full'];
  const owner = plainManifest('owner', {
    presets,
    files: [{ from: 'skill.md', to: '.claude/skills/kept/SKILL.md', strategy: 'owned', target: 'project' }],
  });
  const load = (retired: readonly string[]): unknown => {
    const files = kitFiles([owner, plainManifest('retiring', { presets, retired })], {
      'modules/owner/files/skill.md': '# Kept\n',
    });
    return loadCatalog(['owner', 'retiring'], memoryReader(files));
  };

  it('rejects a retired file that another module still writes, in any case', () => {
    const error = failure(() => load(['.claude/skills/KEPT/SKILL.md']));
    expect([error.file, error.location]).toEqual(['modules/retiring/module.json', 'retired[0]']);
    expect(error.message).toContain('is a file module owner still writes');
  });

  it('loads a catalog whose retired files no module writes', () => {
    expect(load(['.claude/skills/gone/SKILL.md'])).toMatchObject({ defaultPreset: 'medium' });
  });
});

describe('loadCatalog and retired entries (#40)', () => {
  const presets = ['small', 'medium', 'full'];
  const owner = plainManifest('owner', {
    presets,
    files: [
      { to: 'AGENTS.md', strategy: 'blocks', target: 'project' },
      { to: '.claude/settings.json', strategy: 'json', target: 'project' },
    ],
    blocks: [{ file: 'AGENTS.md', id: 'rules', template: 'rules.md' }],
    permissions: { deny: ['Bash(rm -rf:*)'] },
  });
  const load = (retiredEntries: object, own: object = {}): unknown => {
    const retiring = plainManifest('retiring', { presets, retiredEntries, ...own });
    const files = kitFiles([owner, retiring], { 'modules/owner/files/rules.md': 'Rules.\n' });
    return loadCatalog(['owner', 'retiring'], memoryReader(files));
  };

  it.each<[string, object, string, string]>([
    ['a block', { blocks: [{ file: 'AGENTS.md', id: 'rules' }] }, 'blocks[0]', 'a block'],
    ['a deny rule', { permissions: { deny: ['Bash(rm -rf:*)'] } }, 'permissions.deny[0]', 'a deny rule'],
  ])('rejects a retired %s that another module still writes', (_name, retired, location, what) => {
    const error = failure(() => load(retired));
    expect([error.file, error.location]).toEqual([
      'modules/retiring/module.json',
      `retiredEntries.${location}`,
    ]);
    expect(error.message).toContain(`is ${what} module owner still writes`);
  });

  it('rejects a retired MCP server that the module itself still writes', () => {
    const server = { name: 'docs', type: 'http', url: 'https://example.com/mcp' };
    const own = { mcpServers: [server], files: [{ to: '.mcp.json', strategy: 'json', target: 'project' }] };
    const error = failure(() => load({ mcpServers: ['docs'] }, own));
    expect(error.location).toBe('retiredEntries.mcpServers[0]');
    expect(error.message).toContain('is an MCP server this module still writes');
  });

  it('rejects a retired block in a kit state file', () => {
    const error = failure(() => load({ blocks: [{ file: '{{brand.stateDir}}/lock.json', id: 'x' }] }));
    expect(error.location).toBe('retiredEntries.blocks[0].file');
  });

  it('loads a catalog whose retired entries no module writes', () => {
    const retired = {
      blocks: [{ file: 'AGENTS.md', id: 'old' }],
      permissions: { deny: ['Bash(git push:*)'] },
    };
    expect(load(retired)).toMatchObject({ defaultPreset: 'medium' });
  });
});

describe('loadCatalog', () => {
  const small = plainManifest('base', { presets: ['small', 'medium', 'full'] });

  it('loads every module in id order with the presets in chain order', () => {
    const catalog = loadCatalog(['zeta', 'base'], memoryReader(kitFiles([plainManifest('zeta'), small])));
    expect([...catalog.modules.keys()]).toEqual(['base', 'zeta']);
    expect(catalog.presets.map((preset) => preset.name)).toEqual(['small', 'medium', 'full']);
    expect(catalog.defaultPreset).toBe('medium');
  });

  it.each<[string, ManifestData, string, string]>([
    [
      'an unknown preset',
      plainManifest('base', { presets: ['tiny'] }),
      'presets[0]',
      'use small, medium, full',
    ],
    [
      'a gap in the preset chain',
      plainManifest('base', { presets: ['small', 'full'] }),
      'presets',
      'add "medium"',
    ],
    [
      'a conflict with an id that is not a module',
      plainManifest('base', { presets: ['small', 'medium', 'full'], conflicts: ['formater'] }),
      'conflicts[0]',
      'use one of base',
    ],
  ])('rejects a module with %s', (_name, manifest, location, fix) => {
    const error = failure(() => loadCatalog(['base'], memoryReader(kitFiles([manifest]))));
    expect(error.file).toBe('modules/base/module.json');
    expect(error.location).toBe(location);
    expect(error.hint).toContain(fix);
  });

  it.each<[string, unknown, string, string]>([
    [
      'a default that is not a preset',
      { ...PRESETS, default: 'huge' },
      'default',
      'use one of small, medium, full',
    ],
    [
      'a repeated preset',
      { ...PRESETS, presets: [...PRESETS.presets, PRESETS.presets[0]] },
      'presets[3].name',
      'once',
    ],
    [
      'a SessionStart cap over the hook output limit',
      {
        default: 'small',
        presets: [{ name: 'small', description: 'S.', defaults: { sessionStartCap: 20_000 } }],
      },
      'presets[0].defaults.sessionStartCap',
      '10,000-character',
    ],
  ])('rejects presets.json with %s', (_name, presets, location, fix) => {
    const files = { ...kitFiles([small]), 'modules/presets.json': JSON.stringify(presets) };
    const error = failure(() => loadCatalog(['base'], memoryReader(files)));
    expect(error.file).toBe('modules/presets.json');
    expect(error.location).toBe(location);
    expect(error.hint).toContain(fix);
  });
});
