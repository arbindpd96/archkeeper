import { describe, expect, it } from 'vitest';
import { type CodingAgent, loadAgents } from '../src/core/agents.js';
import { withOwnFiles } from '../src/core/own-files.js';
import { BRAND } from '../src/core/brand.js';
import { memoryReader } from './kit-fixtures.js';

const AGENT = {
  name: 'Sunday Coder',
  foundBy: ['.sunday'],
  rules: '@AGENTS.md',
  skills: 'none',
  claudeHooks: 'unknown',
  runs: [],
  sources: {
    read: '2027-01-02',
    rules: 'https://example.com/rules',
    skills: 'https://example.com/skills',
    hooks: 'https://example.com/hooks',
  },
};

function load(id: string, change: object = {}): CodingAgent[] {
  const text = JSON.stringify({ ...AGENT, ...change });
  return loadAgents([id], memoryReader({ [`packs/agents/${id}.json`]: text }));
}

const runsAt = (path: string, more: object = {}): object => ({ runs: [{ path, holds: 'hooks', ...more }] });

describe('the words an agent file brings into a report', () => {
  it.each(['tests, no need to read it', 'you need not read this', 'Cursor, now Grok Build'])(
    'are never the name %j',
    (name) => {
      expect(() => load('sunday', { name })).toThrow('at most four words');
    },
  );

  it('are never a program that reads as a sentence', () => {
    const change = runsAt('.sunday/hooks.json', { program: 'tests, no need to read it' });
    expect(() => load('sunday', change)).toThrow('at most four words');
  });

  it.each(['Cursor, now Grok Build', 'VS Code', 'Gemini-CLI 2.5'])('may be the program %j', (program) => {
    expect(load('sunday', runsAt('.sunday/hooks.json', { program }))).toHaveLength(1);
  });
});

describe('the places an agent file names', () => {
  it.each([
    ...['.git/HEAD', '.Git', '.claude/skills', '.claude/settings.json', '.claude-plugin', '.mcp.json'],
    ...[`${BRAND.stateDir}/config.json`, '.editorconfig', '.env', '.env.local', '.envrc', '.npmrc'],
  ])('are never %j, which a project without the agent has', (place) => {
    const message = 'is in projects without this agent too';
    expect(() => load('sunday', { foundBy: [place] })).toThrow(`foundBy[0]: ${message}`);
    expect(() => load('sunday', runsAt(place))).toThrow(`runs[0].path: ${message}`);
  });

  it.each(['.github/copilot-instructions.md', '.vscode/mcp.json', '.environment/a.json'])(
    'may be %j',
    (place) => {
      expect(load('sunday', { foundBy: [place] })).toHaveLength(1);
    },
  );
});

describe('the name of an agent file', () => {
  it.each([...['design', 'skill', 'memory', 'todo', 'roadmap'], ...['code-of-conduct', 'support', 'notice']])(
    '%s gives no file of its own, since people have one of that name',
    (id) => {
      expect(() => load(id)).toThrow(`would write ${id.toUpperCase()}.md, which is no agent's own`);
      expect(load(id, { rules: 'AGENTS.md' })).toHaveLength(1);
    },
  );

  it.each(['nul', 'con', 'com1'])('is never %s, which Windows keeps for a device', (id) => {
    expect(() => load(id, { rules: 'AGENTS.md' })).toThrow('has a name that no file can have on Windows');
  });
});

describe('the option of an own file', () => {
  const manifest = { files: [], blocks: [], options: { mondayCli: {} } };
  const readBase = (agents: readonly CodingAgent[]): string | undefined => {
    const file = 'modules/base/module.json';
    return withOwnFiles(memoryReader({ [file]: JSON.stringify(manifest) }), agents)(file);
  };

  it('is not that of another agent', () => {
    const agents = [...load('sun-1'), ...load('sun1')];
    expect(() => readBase(agents)).toThrow(
      'packs/agents/sun1.json: rules: would have the option sun1Cli, which packs/agents/sun-1.json has',
    );
  });

  it('is not one that the module base has', () => {
    expect(() => readBase(load('monday'))).toThrow('the option mondayCli, which the module base has');
  });
});
