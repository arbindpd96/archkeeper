import { symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLock } from '../src/core/lock.js';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, realTemp, tempRepo } from './helpers.js';

const RULES = '# Rules\n\nUse tabs.\nRun the tests.\nKeep it small.\nAsk first.\nWrite docs.\n';
const MODE = '{\n  "pluginConfigs": {\n    "cc-plugin-agents-md@builtin": { "mode": "both" }\n  }\n}\n';

describe('MEM-09, an AGENTS.md that does not reach Claude', () => {
  it('is a warning at the file that turns off its reading, with the import to add', () => {
    const [found, more] = findingsIn({ 'CLAUDE.md': 'Mine.\n', 'AGENTS.md': RULES });
    expect(found && line(found)).toBe('MEM-09 warn CLAUDE.md:-');
    expect(found?.fix).toContain('add @AGENTS.md on a line of its own');
    expect(more).toBeUndefined();
    const nested = findingsIn({ '.claude/CLAUDE.md': 'Mine.\n', 'AGENTS.md': RULES });
    expect(nested[0]?.fix).toContain('add @../AGENTS.md ');
  });

  it('names update --restore when the import block was deleted', () => {
    const root = realTemp({ 'CLAUDE.md': 'Mine.\n', 'AGENTS.md': RULES });
    const lock = {
      ...emptyLock({ name: 'kit', version: '1.0.0' }),
      removed: [{ path: 'CLAUDE.md', blockId: 'agents-import' }],
    };
    expect(findingsAt(root, lock)[0]?.fix).toContain('update --restore CLAUDE.md');
  });

  it.each([
    ['an import', { 'CLAUDE.md': '@AGENTS.md\n' }],
    ['a chain of imports', { 'CLAUDE.md': '@a.md\n', 'a.md': '@AGENTS.md\n' }],
    ['no CLAUDE.md', {}],
    ['a stub that points at CLAUDE.md', { 'CLAUDE.md': 'x\n', 'AGENTS.md': '# Agents\n\nSee CLAUDE.md.\n' }],
    ['an empty file', { 'CLAUDE.md': 'x\n', 'AGENTS.md': '\n' }],
  ])('says nothing with %s', (_name, files) => {
    expect(seen({ 'AGENTS.md': RULES, ...files })).toEqual([]);
  });

  it.skipIf(!canSymlink())('says nothing when one file is a link to the other', () => {
    const root = realTemp({ 'AGENTS.md': RULES });
    symlinkSync('AGENTS.md', path.join(root, 'CLAUDE.md'));
    expect(findingsAt(root)).toEqual([]);
  });

  it('is only information of a copy, and of one a rule or a nested memory file imports', () => {
    expect(seen({ 'CLAUDE.md': RULES, 'AGENTS.md': `${RULES}One more.\n` })).toEqual([
      'MEM-09 info CLAUDE.md:-',
    ]);
    const files = { 'CLAUDE.md': 'x\n', 'AGENTS.md': RULES };
    expect(seen({ ...files, '.claude/rules/r.md': '@../../AGENTS.md\n' })).toEqual([
      'MEM-09 info CLAUDE.md:-',
    ]);
    expect(seen({ ...files, 'src/CLAUDE.md': '@../AGENTS.md\n' })).toEqual(['MEM-09 info CLAUDE.md:-']);
  });

  it('is not taken for a stub when it cannot be read', () => {
    const root = realTemp({ 'CLAUDE.md': 'x\n', 'AGENTS.md': '' });
    writeFileSync(path.join(root, 'AGENTS.md'), Buffer.from([0x63, 0xe9, 0x0a]));
    expect(findingsAt(root).map(line)).toEqual(['MEM-09 info CLAUDE.md:-']);
  });

  it('explains a link that git checked out as a file', () => {
    const [found] = findingsIn({ 'CLAUDE.md': 'AGENTS.md', 'AGENTS.md': RULES });
    expect(found?.severity).toBe('warn');
    expect(found?.problem).toContain('symbolic link');
  });

  it('tells what only CLAUDE.local.md does from what the team gets', () => {
    const local = { 'CLAUDE.local.md': '@AGENTS.md\n', 'AGENTS.md': RULES };
    expect(seen(local)).toEqual([]);
    const [found] = findingsIn({ ...local, 'CLAUDE.md': 'x\n' });
    expect(found?.problem).toContain('reaches only you');
    expect(found?.local).toBe(false);
    const [alone] = findingsIn({ ...local, 'CLAUDE.local.md': 'x\n' });
    expect(alone).toMatchObject({ id: 'MEM-09', file: 'CLAUDE.local.md', local: true });
  });

  it('is on AGENTS.md itself when only a file above the project turns it off', () => {
    const top = tempRepo({ 'CLAUDE.md': 'Top.\n', 'app/AGENTS.md': RULES });
    const [found] = findingsAt(path.join(top, 'app'));
    expect(found).toMatchObject({ id: 'MEM-09', severity: 'warn', file: 'AGENTS.md' });
    expect(found?.fix).toContain('create a CLAUDE.md');
  });

  it.skipIf(!canSymlink())('still reports an AGENTS.md doctor does not read', () => {
    const root = realTemp({ 'CLAUDE.md': 'x\n' });
    symlinkSync(realTemp({ 'a.md': '' }), path.join(root, 'AGENTS.md'));
    expect(findingsAt(root).map(line)).toEqual(['MEM-19 info AGENTS.md:-']);
  });
});

describe('MEM-10, the both-files mode in project settings', () => {
  it('is a note at its line where MEM-09 warns or AGENTS.md is reached, so one fault lowers the score once', () => {
    const files = { 'CLAUDE.md': 'x\n', 'AGENTS.md': RULES, '.claude/settings.json': MODE };
    expect(seen(files)).toEqual(['MEM-10 info .claude/settings.json:3', 'MEM-09 warn CLAUDE.md:-']);
    expect(seen({ ...files, 'CLAUDE.md': '@AGENTS.md\n' })).toEqual(['MEM-10 info .claude/settings.json:3']);
    expect(seen({ '.claude/settings.local.json': MODE })).toEqual([
      'MEM-10 info .claude/settings.local.json:3',
    ]);
  });

  it('is a warning where AGENTS.md is not reached and MEM-09 only notes it', () => {
    const files = { 'CLAUDE.md': RULES, 'AGENTS.md': RULES, '.claude/settings.json': MODE };
    expect(seen(files)).toEqual(['MEM-10 warn .claude/settings.json:3', 'MEM-09 info CLAUDE.md:-']);
  });

  it('says nothing of other plugin settings', () => {
    expect(seen({ '.claude/settings.json': '{ "pluginConfigs": { "x@y": { "mode": 1 } } }' })).toEqual([]);
  });
});
