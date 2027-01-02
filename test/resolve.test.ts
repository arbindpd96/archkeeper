import { describe, expect, it } from 'vitest';
import { configPath } from '../src/core/config.js';
import { ResolveError } from '../src/core/errors.js';
import { type Catalog, loadCatalog } from '../src/core/loader.js';
import { type ResolveRequest, resolveModules } from '../src/core/resolve.js';
import { kitFiles, type ManifestData, memoryReader, plainManifest } from './kit-fixtures.js';

const ALL = ['small', 'medium', 'full'];
const MEDIUM_UP = ['medium', 'full'];

function catalogOf(manifests: readonly ManifestData[]): Catalog {
  const ids = manifests.map((manifest) => String(manifest.id));
  return loadCatalog(ids, memoryReader(kitFiles(manifests)));
}

const CATALOG = catalogOf([
  plainManifest('base', { presets: ALL }),
  plainManifest('safety', { presets: ALL, requires: ['base'] }),
  plainManifest('alpha', { presets: ALL, requires: ['base'] }),
  plainManifest('knowledge', { presets: MEDIUM_UP, requires: ['base'] }),
  plainManifest('extras', { requires: ['knowledge'] }),
  plainManifest('python-rules', { presets: MEDIUM_UP, requires: ['base'], when: { stack: ['python'] } }),
  plainManifest('python-lint', { presets: ['full'], requires: ['python-rules'] }),
  plainManifest('lint-report', { presets: ['full'], requires: ['python-lint'] }),
]);

function ids(request: ResolveRequest, catalog = CATALOG): string[] {
  return resolveModules(request, catalog).modules.map((kit) => kit.manifest.id);
}

function resolveError(request: ResolveRequest, catalog = CATALOG): ResolveError {
  try {
    resolveModules(request, catalog);
  } catch (error) {
    if (error instanceof ResolveError) return error;
    throw error;
  }
  throw new Error('the modules resolved without an error');
}

describe('resolveModules', () => {
  it('installs each module after what it requires, breaking ties by id', () => {
    expect(ids({ preset: 'medium', stack: ['ts', 'python'] })).toEqual([
      'base',
      'alpha',
      'knowledge',
      'python-rules',
      'safety',
    ]);
  });

  it('gives the same order whatever the order of the catalog and the request', () => {
    const manifests = [...CATALOG.modules.values()].map((kit): ManifestData => ({ ...kit.manifest }));
    const request = { preset: 'small', stack: [], add: ['extras', 'knowledge'] } as const;
    const expected = ids(request);
    for (const shuffled of [manifests.slice().reverse(), [...manifests.slice(3), ...manifests.slice(0, 3)]]) {
      expect(ids({ ...request, add: [...request.add].reverse() }, catalogOf(shuffled))).toEqual(expected);
    }
  });

  it('adds what an added module requires', () => {
    expect(ids({ preset: 'small', stack: ['ts'], add: ['extras'] })).toEqual([
      'base',
      'alpha',
      'knowledge',
      'extras',
      'safety',
    ]);
  });

  it('leaves out a module whose when does not match, with the reason, and the modules that need it', () => {
    expect(ids({ preset: 'full', stack: ['ts'] })).not.toContain('python-rules');
    expect(resolveModules({ preset: 'full', stack: ['ts'] }, CATALOG).dropped).toEqual([
      { id: 'lint-report', reason: 'requires python-lint, which was left out' },
      { id: 'python-lint', reason: 'requires python-rules, which was left out' },
      { id: 'python-rules', reason: 'needs Python, and the project stack is TypeScript/JavaScript' },
    ]);
  });

  it('leaves out a module whose when.tools names no detected tool, with the reason', () => {
    const catalog = catalogOf([
      plainManifest('base', { presets: ALL }),
      plainManifest('formatting', {
        presets: MEDIUM_UP,
        requires: ['base'],
        when: { tools: ['prettier', 'biome', 'ruff'] },
      }),
      plainManifest('typing', { presets: MEDIUM_UP, requires: ['base'], when: { tools: ['mypy'] } }),
    ]);
    const request = { preset: 'medium', stack: ['ts', 'python'], tools: ['eslint', 'tsc'] } as const;
    const resolution = resolveModules(request, catalog);
    expect(resolution.modules.map((kit) => kit.manifest.id)).toEqual(['base']);
    expect(resolution.dropped).toEqual([
      {
        id: 'formatting',
        reason: 'needs prettier, biome or ruff, and none was detected for TypeScript/JavaScript and Python',
      },
      { id: 'typing', reason: 'needs mypy, which was not detected for TypeScript/JavaScript and Python' },
    ]);
    expect(resolveModules({ ...request, tools: ['ruff'] }, catalog).dropped.map(({ id }) => id)).toEqual([
      'typing',
    ]);
    expect(resolveModules({ preset: 'medium', stack: ['ts'] }, catalog).dropped).toHaveLength(2);
  });

  it('leaves out a module that only a left-out module required', () => {
    const catalog = catalogOf([
      plainManifest('base', { presets: ALL }),
      plainManifest('python-only', {
        presets: ALL,
        requires: ['python-helper'],
        when: { stack: ['python'] },
      }),
      plainManifest('python-helper', { requires: ['base'] }),
    ]);
    const resolution = resolveModules({ preset: 'small', stack: ['ts'] }, catalog);
    expect(resolution.modules.map((kit) => kit.manifest.id)).toEqual(['base']);
    expect(resolution.dropped).toEqual([
      { id: 'python-helper', reason: 'only left-out modules need it, such as python-only' },
      { id: 'python-only', reason: 'needs Python, and the project stack is TypeScript/JavaScript' },
    ]);
  });

  it('lets modules.remove drop a requirement of a module that is left out anyway', () => {
    const catalog = catalogOf([
      plainManifest('base', { presets: ALL }),
      plainManifest('python-only', {
        presets: ALL,
        requires: ['python-helper'],
        when: { stack: ['python'] },
      }),
      plainManifest('python-helper', { presets: ALL, requires: ['base'] }),
    ]);
    const request = { preset: 'small', stack: ['ts'], remove: ['python-helper'] } as const;
    expect(ids(request, catalog)).toEqual(['base']);
    expect(() => resolveModules({ ...request, stack: ['python'] }, catalog)).toThrow(
      'removes "python-helper", which is required: preset small → python-only → python-helper',
    );
  });

  it('keeps a module that is needed through a removed one, and names what that module lacks', () => {
    const catalog = catalogOf([
      plainManifest('a-python', { presets: ALL, requires: ['shared'], when: { stack: ['python'] } }),
      plainManifest('b-start', { presets: ALL, requires: ['b-middle'] }),
      plainManifest('b-middle', { requires: ['removed'] }),
      plainManifest('removed', { presets: ['full'], requires: ['shared'] }),
      plainManifest('shared', { requires: ['also-removed'] }),
      plainManifest('also-removed', { presets: ['full'] }),
    ]);
    const request = { preset: 'small', stack: ['ts'], remove: ['removed', 'also-removed'] } as const;
    expect(resolveError(request, catalog).chain).toEqual([
      'preset small',
      'a-python',
      'shared',
      'also-removed',
    ]);
  });

  it('honours modules.remove and returns the preset it resolved', () => {
    const resolution = resolveModules({ preset: 'small', stack: [], remove: ['safety'] }, CATALOG);
    expect(resolution.modules.map((kit) => kit.manifest.id)).toEqual(['base', 'alpha']);
    expect(resolution.preset.defaults.sessionStartCap).toBe(1200);
  });

  it('evaluates when against the option values it is given, or the defaults', () => {
    const catalog = catalogOf([
      plainManifest('base', { presets: ALL }),
      plainManifest('strict', {
        presets: ALL,
        options: { enabled: { type: 'boolean', default: false, description: 'Turns the module on.' } },
        when: { options: { enabled: true } },
      }),
    ]);
    const byDefault = resolveModules({ preset: 'small', stack: [] }, catalog);
    expect(byDefault.dropped).toEqual([{ id: 'strict', reason: 'needs option enabled to be true' }]);
    const options = new Map([['strict', { enabled: true }]]);
    expect(ids({ preset: 'small', stack: [], options }, catalog)).toEqual(['base', 'strict']);
  });

  it('says the project has no stack when a stack-specific module is left out', () => {
    expect(resolveModules({ preset: 'medium', stack: [] }, CATALOG).dropped).toEqual([
      { id: 'python-rules', reason: 'needs Python, and the project stack is none' },
    ]);
  });
});

describe('resolveModules errors', () => {
  const config = configPath();
  const broken = catalogOf([
    plainManifest('base', { presets: ALL }),
    plainManifest('knowledge', { presets: MEDIUM_UP, requires: ['base', 'ghost'] }),
    plainManifest('cycle-a', { presets: ['full'], requires: ['cycle-b'] }),
    plainManifest('cycle-b', { requires: ['cycle-a'] }),
    plainManifest('linter', { requires: ['base'], conflicts: ['formatter'] }),
    plainManifest('formatter', { requires: ['base'] }),
  ]);

  interface ErrorCase {
    name: string;
    request: ResolveRequest;
    file: string;
    location: string;
    problem: string;
    fix: string;
  }
  const cases: ErrorCase[] = [
    {
      name: 'an unknown preset',
      request: { preset: 'huge', stack: [] },
      file: config,
      location: 'preset',
      problem: '"huge" is not a preset',
      fix: 'use one of small',
    },
    {
      name: 'an unknown module to add',
      request: { preset: 'small', stack: [], add: ['ghost'] },
      file: config,
      location: 'modules.add[0]',
      problem: '"ghost" is not a module',
      fix: 'use one of base',
    },
    {
      name: 'an unknown module to remove',
      request: { preset: 'small', stack: [], remove: ['ghost'] },
      file: config,
      location: 'modules.remove[0]',
      problem: 'is not a module',
      fix: 'use one of',
    },
    {
      name: 'a module both added and removed',
      request: { preset: 'small', stack: [], add: ['linter'], remove: ['linter'] },
      file: config,
      location: 'modules.remove[0]',
      problem: 'is also in modules.add',
      fix: 'not both',
    },
    {
      name: 'a missing dependency',
      request: { preset: 'medium', stack: [] },
      file: 'modules/knowledge/module.json',
      location: 'requires[1]',
      problem: 'requires "ghost", which is not a module: preset medium → knowledge → ghost',
      fix: 'add modules/ghost/module.json',
    },
    {
      name: 'removing a module another one requires',
      request: { preset: 'small', stack: [], add: ['formatter'], remove: ['base'] },
      file: config,
      location: 'modules.remove[0]',
      problem: 'removes "base", which is required: modules.add → formatter → base',
      fix: 'also remove formatter',
    },
    {
      name: 'a cycle',
      request: { preset: 'small', stack: [], add: ['cycle-a'] },
      file: 'modules/cycle-a/module.json',
      location: 'requires',
      problem: 'cycle: cycle-a → cycle-b → cycle-a',
      fix: 'remove one of these requires',
    },
    {
      name: 'a conflict',
      request: { preset: 'small', stack: [], add: ['linter', 'formatter'] },
      file: 'modules/linter/module.json',
      location: 'conflicts[0]',
      problem:
        'conflicts with "formatter" (modules.add → formatter), and both are selected: modules.add → linter',
      fix: 'leave one of them out: drop linter from modules.add, or drop formatter from modules.add, in',
    },
  ];

  it.each(cases)('rejects $name with the chain and a fix', ({ request, file, location, problem, fix }) => {
    const error = resolveError(request, broken);
    expect(error.file).toBe(file);
    expect(error.location).toBe(location);
    expect(error.message).toContain(problem);
    expect(error.hint).toContain(fix);
  });

  describe('a conflict hint names the change that leaves a module out', () => {
    const conflicting = catalogOf([
      plainManifest('base', { presets: ALL }),
      plainManifest('linter', { presets: ALL, requires: ['base'], conflicts: ['formatter'] }),
      plainManifest('formatter', { presets: ['full'], requires: ['base'] }),
      plainManifest('format-pack', { requires: ['formatter'] }),
      plainManifest('strict-a', { requires: ['base'], conflicts: ['strict-b'] }),
      plainManifest('strict-b', { requires: ['base'] }),
      plainManifest('strict-pair', { requires: ['strict-a', 'strict-b'] }),
    ]);

    it.each<[string, ResolveRequest, string]>([
      [
        'a preset member and a module something requires',
        { preset: 'small', stack: [], add: ['format-pack'] },
        'list linter in modules.remove, or drop format-pack, which needs formatter, from modules.add',
      ],
      [
        'a preset member that is also in modules.add',
        { preset: 'small', stack: [], add: ['linter', 'formatter'] },
        'drop linter from modules.add and list it in modules.remove, or drop formatter from modules.add',
      ],
    ])('for %s', (_name, request, fix) => {
      expect(resolveError(request, conflicting).hint).toContain(fix);
    });

    it('names the one module to drop when it needs both', () => {
      const request = { preset: 'small', stack: [], add: ['strict-pair'] } as const;
      expect(resolveError(request, conflicting).hint).toBe(
        `drop strict-pair from modules.add in ${config}: it needs both strict-a and strict-b`,
      );
    });
  });

  it('keeps the chain as data for the CLI', () => {
    expect(resolveError({ preset: 'medium', stack: [] }, broken).chain).toEqual([
      'preset medium',
      'knowledge',
      'ghost',
    ]);
  });
});
