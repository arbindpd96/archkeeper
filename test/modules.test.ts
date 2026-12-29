import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readKit } from '../src/cli/kit.js';
import { templatePath } from '../src/core/loader.js';
import { resolveModules } from '../src/core/resolve.js';
import { frontmatterOf } from '../src/core/skill-rules.js';
import { PAYLOADS, PRESET_HOOKS } from './e2e/project.js';
import { REPO_ROOT } from './helpers.js';

const catalog = readKit(REPO_ROOT);
const SKILL_FILE = /^\.claude\/skills\/([a-z0-9-]+)\/SKILL\.md$/;

// The v0.1 preset table in docs/ROADMAP.md and #19.
const MEMBERSHIP: Record<string, readonly string[]> = {
  base: ['small', 'medium', 'full'],
  safety: ['small', 'medium', 'full'],
  'feature-memory': ['small', 'medium', 'full'],
  knowledge: ['medium', 'full'],
  'architecture-map': ['medium', 'full'],
  'format-on-edit': ['medium', 'full'],
  'stop-check': ['full'],
  // v0.2 M4
  'duplicate-check': ['full'],
};

describe('the modules', () => {
  it('are exactly the seven of the v0.1 table and the duplicate check, and every manifest loads', () => {
    expect([...catalog.modules.keys()].sort()).toEqual(Object.keys(MEMBERSHIP).sort());
  });

  it.each(Object.entries(MEMBERSHIP))('%s lists the presets of the v0.1 table', (id, presets) => {
    expect(catalog.modules.get(id)?.manifest.presets).toEqual(presets);
  });

  it.each(['small', 'medium', 'full'])('the %s preset resolves to its column of the table', (preset) => {
    const expected = Object.keys(MEMBERSHIP).filter((id) => MEMBERSHIP[id]?.includes(preset));
    const request = { preset, stack: ['ts'], tools: ['prettier', 'eslint'] } as const;
    const resolved = resolveModules(request, catalog).modules.map((kit) => kit.manifest.id);
    expect([...resolved].sort()).toEqual(expected.sort());
    expect(resolved[0]).toBe('base');
  });

  it.each(Object.entries(PRESET_HOOKS))(
    'the %s preset registers the hooks the end-to-end test expects, each with a payload there',
    (preset, hooks) => {
      const { modules } = resolveModules({ preset, stack: ['ts'], tools: ['prettier'] }, catalog);
      const scripts = modules.flatMap((kit) => kit.manifest.hooks.map(({ script }) => script));
      expect(scripts.map((script) => path.basename(script, '.mjs')).sort()).toEqual([...hooks]);
      expect(Object.keys(PAYLOADS)).toEqual(expect.arrayContaining([...hooks]));
    },
  );

  it.each(['medium', 'full'])(
    'the %s preset leaves format-on-edit out, saying why, where no formatter is found',
    (preset) => {
      const resolution = resolveModules({ preset, stack: ['ts'], tools: ['eslint', 'vitest'] }, catalog);
      expect(resolution.dropped).toEqual([
        {
          id: 'format-on-edit',
          reason: 'needs prettier, biome or ruff, and none was detected for the ts stack',
        },
      ]);
    },
  );

  it('form the small ⊂ medium ⊂ full chain with the SessionStart caps of ADR-0015', () => {
    expect(catalog.presets.map(({ name, defaults }) => [name, defaults.sessionStartCap])).toEqual([
      ['small', 1200],
      ['medium', 3000],
      ['full', 4000],
    ]);
    expect(catalog.defaultPreset).toBe('medium');
  });

  it('write skills only as .claude/skills/<name>/SKILL.md named after their folder, never into .claude/commands/', () => {
    const files = [...catalog.modules.values()].flatMap((kit) =>
      kit.manifest.files.map((file) => ({ kit, file })),
    );
    expect(files.filter(({ file }) => file.to.startsWith('.claude/commands/'))).toEqual([]);
    const skills = files.filter(({ file }) => file.to.startsWith('.claude/skills/'));
    expect(skills.length).toBeGreaterThan(0);
    for (const { kit, file } of skills) {
      const folder = SKILL_FILE.exec(file.to)?.[1];
      expect(folder, file.to).toBeDefined();
      const text = file.from === undefined ? '' : kit.sources.get(templatePath(kit.manifest.id, file.from));
      expect(frontmatterOf(text ?? '')?.get('name'), file.to).toBe(folder);
    }
  });

  it('give the safety module an optOut list for protections removed on purpose', () => {
    expect(catalog.modules.get('safety')?.manifest.options.optOut).toMatchObject({
      type: 'string-list',
      default: [],
    });
  });
});
