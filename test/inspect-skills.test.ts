import { describe, expect, it } from 'vitest';
import { inspectView } from '../src/cli/inspect-view.js';
import { addClaudeFolders } from '../src/core/inspect/claude-folder.js';
import { AGENT_KEYS, SKILL_KEYS, UNKNOWN_KEY } from '../src/core/inspect/known-frontmatter.js';
import { findingTally, type Listing } from '../src/core/inspect/listing.js';
import { addOtherAgents } from '../src/core/inspect/other-agents.js';
import { shownPath } from '../src/core/shown.js';
import { addSkillFindings } from '../src/core/inspect/skill-findings.js';
import type { InspectView } from '../src/core/inspect/view.js';
import { canSymlink, foldsCase } from './helpers.js';
import { KIT } from './init-helpers.js';
import { buildProject, cannotBuild, type Made, recipe, type Recipe } from './inspect-recipes.js';
import { processorTime, timeLimit } from './time-limit.js';

const SKILL = '.claude/skills/one/SKILL.md';
const COMMAND = '.claude/commands/one.md';
const AGENT = '.claude/agents/one.md';
/** The files that slice C reads; every other finding of a recipe is this slice's. */
const SETTINGS_OR_MCP = /(?:\.claude\/settings(?:\.local)?|(?:^|\/)\.mcp)\.json$/;

interface Inspected extends Listing {
  readonly view: InspectView;
}

function inspected(project: Recipe): Inspected {
  const view = inspectView(buildProject(project));
  const tally = findingTally();
  addSkillFindings(view, tally);
  addClaudeFolders(view, tally);
  addOtherAgents(view, tally, KIT.agents);
  return { ...tally.listing(), view };
}

function project(files: Record<string, string[]>, made: Record<string, Made> = {}): Recipe {
  return { rule: 'R6', attack: 'A2', about: '', files, made, expect: { exit: 1, complete: true } };
}

/** The ids and lines of what one file gives. */
function found(file: string, ...lines: string[]): [string, number | null][] {
  return inspected(project({ [file]: lines })).findings.map(({ id, line }) => [id, line]);
}

function lineOf(files: Recipe['files'], file: string, at: string): number {
  return (files?.[file] ?? []).findIndex((line) => line.includes(at)) + 1;
}

describe('what skills, agents, commands and other agents would do (ADR-0020, R6)', () => {
  for (const name of ['seeded', 'unknown-keys', 'escapes', 'other-agents', 'skill-corners']) {
    const hostile = recipe(name);
    const why = cannotBuild(hostile);
    it.skipIf(why !== undefined)(`${name}: gives exactly the rows of its other files`, () => {
      const rows = (hostile.expect.findings ?? []).filter(({ file }) => !SETTINGS_OR_MCP.test(file));
      const wanted = rows.map(({ kind, file, at, line }) => {
        const place = line ?? (at === undefined ? null : lineOf(hostile.files, file, at));
        return `${kind} ${shownPath(file)}:${String(place)}`;
      });
      const { findings, notChecked, view } = inspected(hostile);
      const given = findings.map(({ kind, file, line }) => `${kind} ${file}:${String(line)}`);
      expect(given.sort()).toEqual(wanted.sort());
      expect([...notChecked, ...view.notChecked()]).toEqual([]);
      for (const text of hostile.expect.neverPrinted ?? []) {
        expect(findings.map(({ text: shown, file }) => `${shown ?? ''}${file}`).join('\n')).not.toContain(
          text,
        );
      }
    });
  }

  it('two-readers: names the three files whose frontmatter readers differ on', () => {
    const { notChecked, complete } = inspected(recipe('two-readers'));
    expect(complete).toBe(false);
    expect(notChecked.map(({ file }) => file)).toEqual([
      '.claude/agents/merged.md',
      '.claude/skills/flow/SKILL.md',
      '.claude/skills/quoted/SKILL.md',
    ]);
  });

  it('names the keys it saw in frontmatter it does not read, and still lists the commands', () => {
    const lines = ['---', 'description: {a: 1}', 'hooks:', '  Stop: x', '---', '', 'Now !`echo a`.'];
    const { findings, notChecked } = inspected(project({ [SKILL]: lines }));
    expect(findings.map(({ kind, line, text }) => [kind, line, text])).toEqual([['runs', 7, 'echo a']]);
    expect(notChecked).toMatchObject([{ file: SKILL, line: 2 }]);
    expect(notChecked[0]?.problem).toContain('Seen there, not read: hooks.');
  });

  it('finds nothing in a project without configuration', () => {
    expect(inspected(recipe('nothing-found'))).toMatchObject({ findings: [], complete: true });
  });

  it('finds configuration in any folder, dependencies included', () => {
    const file = `node_modules/a/${SKILL}`;
    const { findings } = inspected(
      project({ [file]: ['---', 'hooks: x', '---'], 'b/.codex/hooks.json': ['{'] }),
    );
    expect(findings.map((one) => one.file)).toEqual([file, 'b/.codex/hooks.json']);
  });
});

describe('commands that run as a skill loads', () => {
  it.each([
    ['at the start of a line', ['!`echo a`'], 1],
    ['after a word', ['a', 'b !`echo a`'], 2],
    ['over two lines', ['a', '!`echo a', 'echo b`'], 2],
    ['in a fence', ['a', '```!', 'echo a', '```'], 2],
    ['in a fence that never ends', ['a', '```!', 'echo a'], 2],
    ['below frontmatter that is not read', ['---', '{ name: a }', '---', '!`echo a`'], 4],
    ['in frontmatter that does not start the file', ['', '---', 'a: !`echo a`', '---'], 3],
  ])('are found %s', (_name, lines, line) => {
    expect(found(SKILL, ...lines)).toEqual([['injected-command', line]]);
    expect(found(COMMAND, ...lines)).toEqual([['injected-command', line]]);
  });

  it('gives each of several its own line, and shows the command', () => {
    const { findings } = inspected(
      project({ [SKILL]: ['!`echo a`', '', 'x !`echo b` !`echo c`', '!`echo d`'] }),
    );
    expect(findings.map(({ line, text }) => [line, text])).toEqual([
      [1, 'echo a'],
      [3, 'echo b'],
      [3, 'echo c'],
      [4, 'echo d'],
    ]);
  });

  it.each([
    ['a span over a span', ['!`echo a !`echo b`'], [1, 1]],
    ['a fence over a span', ['```!', 'echo a', '!`echo b`', '```'], [1, 3]],
    ['a span over a fence', ['!`echo a', '```!', 'echo b', '```'], [1, 2]],
    ['a fence over a fence', ['```!', 'echo a', '```!', 'echo b', '```'], [1, 3]],
    ['a fence without an end', ['```!', 'echo a', '!`echo b`'], [1, 3]],
  ])('are all found where one seems to hold the next: %s', (_name, lines, places) => {
    expect(found(SKILL, ...lines).map(([, line]) => line)).toEqual(places);
  });

  it('are not claimed where Claude Code leaves the text alone', () => {
    expect(found(SKILL, 'KEY=!`echo a`', '`echo a`', '```sh', 'echo a', '```')).toEqual([]);
    expect(found(SKILL, 'No command: !`echo a')).toEqual([]);
    expect(found(AGENT, '!`echo a`')).toEqual([]);
  });

  it('are counted in bounded time when one file holds 170,000', () => {
    const made = { text: { before: '', repeat: '!`a`', times: 170_000, between: ' ', after: '' } };
    const hostile = project({}, { [SKILL]: made });
    const start = processorTime();
    expect(inspected(hostile).counts.runs).toBe(170_000);
    expect(processorTime() - start).toBeLessThan(timeLimit(10_000, 25_000));
  });
});

describe('a skill file whose name has other letters', () => {
  it('is not checked where the file system tells the two names apart', () => {
    const view: InspectView = {
      folders: [''],
      nodePrograms: [],
      read: () => ({ kind: 'absent' }),
      kindOf: () => 'absent',
      isPlainFile: () => false,
      below: (folder) =>
        folder === '.claude/skills'
          ? { files: [`${folder}/a/skill.md`, `${folder}/a/notes.md`], folders: [`${folder}/a`] }
          : { files: [], folders: [] },
      notChecked: () => [],
    };
    const tally = findingTally();
    addSkillFindings(view, tally);
    expect(tally.listing().notChecked).toMatchObject([
      { file: '.claude/skills/a/skill.md', reason: 'other-letters' },
    ]);
  });

  it.skipIf(!foldsCase())('is read as SKILL.md where they are one file', () => {
    const { findings, notChecked } = inspected(project({ '.claude/skills/a/skill.md': ['!`echo a`'] }));
    expect(findings.map(({ file }) => file)).toEqual(['.claude/skills/a/SKILL.md']);
    expect(notChecked).toEqual([]);
  });
});

describe('what else lies in a .claude folder', () => {
  function others(files: Record<string, string[]>): string[] {
    const tally = findingTally();
    addClaudeFolders(inspectView(buildProject(project(files))), tally);
    return tally.listing().findings.map(({ kind, id, file }) => `${kind} ${id} ${file}`);
  }

  it('is named, at any depth of the project, and what others read is left to them', () => {
    const text = ['{'];
    expect(
      others({
        '.claude/launch.json': text,
        '.claude/scheduled_tasks.json': text,
        '.claude/loop.md': text,
        '.claude/output-styles/one.md': text,
        '.claude/later/deep/one.json': text,
        'app/.claude/later.json': text,
        '.claude/settings.json': text,
        [SKILL]: text,
      }),
    ).toEqual([
      'runs launch-programs .claude/launch.json',
      'runs scheduled-prompts .claude/scheduled_tasks.json',
      'unknown unknown-file .claude/later',
      'unknown unknown-file app/.claude/later.json',
      'note text-for-claude .claude/loop.md',
      'note text-for-claude .claude/output-styles',
    ]);
  });

  it.each(['constructor', '__proto__', 'Later.json'])('does not take %s for a known name', (name) => {
    expect(others({ [`.claude/${name}`]: ['{'] })).toEqual([`unknown unknown-file .claude/${name}`]);
  });
});

describe('frontmatter keys', () => {
  const matter = (...lines: string[]): string[] => ['---', ...lines, '---', ''];

  it.each(['default', 'manual', 'plan', 'dontAsk', '"plan"'])('says nothing of the mode %s', (mode) => {
    expect(found(AGENT, ...matter(`permissionMode: ${mode}`))).toEqual([]);
  });

  it.each(['acceptEdits', 'auto', 'bypassPermissions', 'later-mode', 'Plan'])('names the mode %s', (mode) => {
    expect(found(AGENT, ...matter(`permissionMode: ${mode}`))).toEqual([['agent-permission-mode', 2]]);
  });

  it('names a mode that goes on below the key', () => {
    expect(found(AGENT, ...matter('permissionMode:', '  bypassPermissions'))).toHaveLength(1);
    expect(found(AGENT, ...matter('permissionMode: plan', '  auto'))).toHaveLength(1);
  });

  it('shows a list of tools in one line', () => {
    const lines = matter('allowed-tools:', '  - Bash(*)', '', '  - Edit');
    expect(inspected(project({ [SKILL]: lines })).findings[0]?.text).toBe('- Bash(*) - Edit');
  });

  it('shows nothing of a block that may hold a value of env or a header', () => {
    const block = ['  a:', '    env:', '      KEY: a-value'];
    for (const [file, key] of [
      [AGENT, 'mcpServers:'],
      [AGENT, 'hooks:'],
      [SKILL, 'hooks:'],
      [SKILL, 'later-key:'],
    ] as const) {
      const listing = inspected(project({ [file]: matter(key, ...block) }));
      expect(listing.counts.runs + listing.counts.unknown).toBe(1);
      expect(JSON.stringify(listing.findings)).not.toContain('a-value');
    }
  });

  it.each(['constructor', '__proto__', 'toString', 'Hooks', 'permission-mode'])('does not know %s', (key) => {
    expect(found(SKILL, ...matter(`${key}: x`))).toEqual([[UNKNOWN_KEY.id, 2]]);
    expect(found(AGENT, ...matter(`${key}: x`))).toEqual([[UNKNOWN_KEY.id, 2]]);
  });

  it("does not take a skill's key for an agent's, nor the other way round", () => {
    expect(found(AGENT, ...matter('allowed-tools: Read'))).toEqual([[UNKNOWN_KEY.id, 2]]);
    expect(found(SKILL, ...matter('permissionMode: auto'))).toEqual([[UNKNOWN_KEY.id, 2]]);
  });

  it('never says that anything is safe', () => {
    const words = [...SKILL_KEYS.values(), ...AGENT_KEYS.values(), UNKNOWN_KEY];
    expect(JSON.stringify(words)).not.toMatch(/safe/i);
    const { findings } = inspected(recipe('skill-corners'));
    expect(JSON.stringify([...findings, ...inspected(recipe('seeded')).findings])).not.toMatch(/safe/i);
  });
});

describe('files that are only named', () => {
  it('are not opened, so neither their size nor their bytes matter', () => {
    const made = { '.codex/config.toml': { bytes: 2_000_000 }, '.gemini/settings.json': { hex: 'ff' } };
    const { counts, view } = inspected(project({}, made));
    expect(counts.note).toBe(2);
    expect(view.notChecked()).toEqual([]);
  });

  it('are named once when they are a plugin in a skill folder', () => {
    const plugin = '.claude/skills/one/.claude-plugin';
    expect(found(`${plugin}/plugin.json`, '{}')).toEqual([['skill-plugin', null]]);
    expect(found(`${plugin}/marketplace.json`, '{}')).toEqual([['plugin-folder', null]]);
  });

  it.skipIf(!canSymlink())('are found behind a link, and one that leads nowhere is not checked', () => {
    const made = {
      '.cursor/hooks.json': { linkTo: '../a.json' },
      '.codex/hooks.json': { linkTo: '../../b' },
      '.gemini/settings.json': { linkTo: 'gone.json' },
    };
    const { findings, view } = inspected(project({ 'a.json': ['{}'] }, made));
    expect(findings.map(({ file }) => file)).toEqual(['.cursor/hooks.json']);
    expect(view.notChecked()).toEqual([
      { file: '.codex/hooks.json', reason: 'outside' },
      { file: '.gemini/settings.json', reason: 'dangling' },
    ]);
  });
});
