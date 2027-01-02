import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pluginNameProblems } from '../scripts/plugin-rules.mjs';
import { BRAND, DISCLAIMER } from '../src/core/brand.js';
import { REPO_ROOT } from './helpers.js';

describe('BRAND', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(BRAND)).toBe(true);
  });

  it('uses one slug for the package, the bin, the plugin and the marketplace', () => {
    const names = [BRAND.binName, BRAND.displayName, BRAND.pluginName, BRAND.marketplaceName];
    expect(names.every((name) => name === BRAND.npmName)).toBe(true);
  });

  it('keeps the state directory as a dot-folder at the project root, outside .claude/', () => {
    expect(BRAND.stateDir).toBe(`.${BRAND.npmName}`);
    expect(BRAND.stateDir).not.toContain('/');
  });

  it('derives the project paths and suffixes from the slug', () => {
    expect(BRAND.hookDir).toBe(`.claude/hooks/${BRAND.npmName}`);
    expect(BRAND.rulesDir).toBe(`.claude/rules/${BRAND.npmName}`);
    expect(BRAND.markerPrefix).toBe(BRAND.npmName);
    expect(BRAND.sidecarSuffix).toBe(`.${BRAND.npmName}-new`);
  });
});

describe('DISCLAIMER', () => {
  it('is the non-affiliation notice', () => {
    expect(DISCLAIMER).toMatch(/^Independent community project; not affiliated with, endorsed by/);
    expect(DISCLAIMER).toContain('Claude and Claude Code are trademarks of Anthropic, PBC.');
  });

  it('is in no hook the kit ships, since only the CLI shows it', () => {
    const folder = path.join(REPO_ROOT, 'dist/hooks');
    const hooks = readdirSync(folder).filter((name) => name.endsWith('.mjs'));
    expect(hooks).not.toEqual([]);
    for (const name of hooks) {
      const hook = readFileSync(path.join(folder, name), 'utf8');
      expect(hook, name).toContain('BRAND = Object.freeze({');
      expect(hook, name).not.toContain('Independent community project');
    }
  });
});

describe('plugin and marketplace names', () => {
  it.each([
    ['pluginName', BRAND.pluginName],
    ['marketplaceName', BRAND.marketplaceName],
  ])('BRAND.%s passes the Claude Code plugin validator rules', (_, name) => {
    expect(pluginNameProblems(name)).toEqual([]);
  });

  it.each([
    ['claude-kit', 'reserved prefix'],
    ['Claude__Kit', 'reserved prefix'],
    ['anthropic-tools', 'reserved prefix'],
    ['anthropics-tools', 'reserved prefix'],
    ['cc-plugin-kit', 'reserved prefix'],
    ['claude-code', 'reserved name'],
    ['claude-mods', 'reserved name'],
    ['anthropic', 'reserved name'],
    ['official-claude-kit', '"official" next to claude or anthropic'],
    ['kit-for-claude', '"claude" as a whole word'],
    ['kit-for-anthropic', '"anthropic" as a whole word'],
    ['my kit', 'not kebab-case'],
    ['kit:core', 'not kebab-case'],
    ['kit/core', 'not kebab-case'],
  ])('rejects %s (%s)', (name, problem) => {
    expect(pluginNameProblems(name)).toContain(problem);
  });
});
