import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readKit } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import { templatePath } from '../src/core/loader.js';
import { resolveModules } from '../src/core/resolve.js';
import { RETIRED_MODULES } from '../src/core/retired-modules.js';
import { frontmatterOf } from '../src/core/skill-rules.js';
import { kitScope, renderTemplate } from '../src/core/template.js';
import { PAYLOADS, PRESET_HOOKS } from './e2e/project.js';
import { REPO_ROOT } from './helpers.js';

const catalog = readKit(REPO_ROOT);
const SKILL_FILE = /^\.claude\/skills\/([a-z0-9-]+)\/SKILL\.md$/;

// The presets that hold each module. Only `init --guided` adds first-task.
const MEMBERSHIP: Record<string, readonly string[]> = {
  base: ['small', 'medium', 'full'],
  safety: ['small', 'medium', 'full'],
  'feature-memory': ['small', 'medium', 'full'],
  proof: ['small', 'medium', 'full'],
  knowledge: ['medium', 'full'],
  'architecture-map': ['medium', 'full'],
  'format-on-edit': ['medium', 'full'],
  'stop-check': ['full'],
  'first-task': [],
  // doctor checks the memory files in every preset.
  'doctor-fix': ['small', 'medium', 'full'],
  // update can leave a conflict in every preset.
  resolve: ['small', 'medium', 'full'],
  // It is in every preset because `normal`, its default, writes nothing (ADR-0023).
  permissions: ['small', 'medium', 'full'],
  'duplicate-check': ['full'],
  // A project without a user interface has no use for it.
  'design-system': [],
  // It does nothing alone: feature-memory, proof and stop-check each bring it.
  turn: [],
};

describe('the kit modules', () => {
  it('are the modules of the table, and every manifest loads', () => {
    const modules = [...catalog.modules.values()].filter((kit) => kit.pack === undefined);
    expect(modules.map((kit) => kit.manifest.id).sort()).toEqual(Object.keys(MEMBERSHIP).sort());
  });

  it('have taken back no id of a module that is gone', () => {
    expect([...RETIRED_MODULES].filter((id) => catalog.modules.has(id))).toEqual([]);
  });

  it.each(Object.entries(MEMBERSHIP))('%s lists the presets of the table', (id, presets) => {
    expect(catalog.modules.get(id)?.manifest.presets).toEqual(presets);
  });

  it.each(['small', 'medium', 'full'])('the %s preset resolves to its column and turn', (preset) => {
    const expected = [...Object.keys(MEMBERSHIP).filter((id) => MEMBERSHIP[id]?.includes(preset)), 'turn'];
    const request = { preset, stack: ['ts'], tools: ['prettier', 'eslint'] } as const;
    const { modules } = resolveModules(request, catalog);
    const resolved = modules.filter((kit) => kit.pack === undefined).map((kit) => kit.manifest.id);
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
          reason: 'needs prettier, biome or ruff, and none was detected for TypeScript/JavaScript',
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
      const rendered = (text: string): string => renderTemplate(text, kitScope(BRAND), kit.file);
      const folder = SKILL_FILE.exec(rendered(file.to))?.[1];
      expect(folder, file.to).toBeDefined();
      const text = file.from === undefined ? '' : kit.sources.get(templatePath(kit.manifest.id, file.from));
      expect(frontmatterOf(rendered(text ?? ''))?.get('name'), file.to).toBe(folder);
    }
  });

  it('give the safety module an optOut list for protections removed on purpose', () => {
    expect(catalog.modules.get('safety')?.manifest.options.optOut).toMatchObject({
      type: 'string-list',
      default: [],
    });
  });
});
