import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { InspectFinding, NotChecked } from '../src/core/inspect/finding.js';
import { findingTally, MAX_LISTED } from '../src/core/inspect/listing.js';
import { agentFolders } from '../src/core/inspect/other-agents.js';
import { shownText } from '../src/core/shown.js';
import { KIT } from './init-helpers.js';
import { recipeText, TOKEN } from './inspect-texts.js';

const SETTINGS = '.claude/settings.json';

function hook(line: number, more: Partial<InspectFinding> = {}): InspectFinding {
  const words = { problem: 'a command hook.', why: 'It runs.', fix: 'open the file there.' };
  return { id: 'hook-command', kind: 'runs', file: SETTINGS, line, kit: false, ...words, ...more };
}

function gap(file: string, line: number | null = null): NotChecked {
  return { file, line, reason: 'two-readers', problem: 'a key is there twice.' };
}

describe('the listing of what was found', () => {
  it('lists 100 of the flood recipe and counts all 5,001', () => {
    const tally = findingTally();
    const commands = [...recipeText('flood', SETTINGS).matchAll(/"command": "([^"]*)"/g)];
    for (const [index, [, command = '']] of commands.entries()) {
      tally.add(hook(index + 2, { text: shownText(command) }));
    }
    const { counts, findings, complete } = tally.listing();
    expect(counts.runs).toBe(5001);
    expect(findings).toHaveLength(MAX_LISTED);
    expect(complete).toBe(true);
  });

  it('caps each kind on its own, so a flood of one hides no other', () => {
    const tally = findingTally(2);
    for (let line = 1; line <= 9; line += 1) tally.add(hook(line));
    tally.add(hook(99, { kind: 'sends', id: 'mcp-url' }));
    const { counts, findings } = tally.listing();
    expect(findings.map(({ kind, line }) => [kind, line])).toEqual([
      ['runs', 1],
      ['runs', 2],
      ['sends', 99],
    ]);
    expect(counts).toEqual({ runs: 9, allows: 0, sends: 1, unknown: 0, note: 0, notChecked: 0 });
  });

  it('lists the same whatever order the files are read in', () => {
    const items = Array.from({ length: 50 }, (_, index) =>
      hook(index % 7, { file: `${String(index % 5)}/${SETTINGS}`, id: `id-${String(index)}` }),
    );
    const listingOf = (findings: InspectFinding[]): unknown => {
      const tally = findingTally(10);
      findings.forEach(tally.add);
      return tally.listing();
    };
    expect(listingOf(items.toReversed())).toEqual(listingOf(items));
  });

  it("puts the kit's own hooks last, so they push nothing else off the list", () => {
    const tally = findingTally(1);
    tally.add(hook(1, { kit: true }));
    tally.add(hook(2));
    expect(tally.listing().findings.map(({ line }) => line)).toEqual([2]);
    expect(tally.listing().counts.runs).toBe(2);
  });

  it('puts the files of the root first, then those of each folder by its depth', () => {
    const files = [
      '.mcp.json',
      SETTINGS,
      '.claude/agents/a.md',
      '.claude/skills/a/SKILL.md',
      '.a/.mcp.json',
      `.a/${SETTINGS}`,
      `a/${SETTINGS}`,
      `.a/b/${SETTINGS}`,
    ];
    const tally = findingTally();
    for (const file of files.toReversed()) {
      tally.add(hook(1, { file }));
      tally.skip(gap(file));
    }
    const { findings, notChecked } = tally.listing();
    expect(findings.map(({ file }) => file)).toEqual(files);
    expect(notChecked.map(({ file }) => file)).toEqual(files);
  });

  it('says for each file how much of it is left out, the root first and capped', () => {
    const tally = findingTally(2);
    for (const file of ['c d', 'b', 'a/b', 'a']) {
      tally.add(hook(1, { file }));
      tally.add(hook(2, { file }));
      tally.skip(gap(file));
    }
    expect(tally.listing()).toMatchObject({
      leftOut: [
        { file: 'b', count: 2 },
        { file: '"c d"', count: 3 },
      ],
      filesNotNamed: 1,
    });
    expect(findingTally().listing()).toMatchObject({ leftOut: [], filesNotNamed: 0 });
  });

  it.each([
    [SETTINGS, '.mcp.json'],
    ['.vscode/mcp.json', '.claude-plugin'],
    ['.cursor/hooks.json', SETTINGS],
    ['.github/hooks/a.json', '.mcp.json'],
  ])('lists %s of the root beside many %s in folders below, whatever their names', (file, below) => {
    for (const name of ['!', '!.claude', '!.vscode']) {
      const tally = findingTally(2, agentFolders(KIT.agents));
      for (let index = 0; index < 5; index += 1) {
        tally.add(hook(1, { file: `${name.replace('!', `!${String(index)}`)}/${below}` }));
      }
      tally.add(hook(1, { file }));
      expect(tally.listing().findings[0]?.file).toBe(file);
    }
  });

  it.each(['.mcp.json', 'CLAUDE.md', 'AGENTS.md', 'node.exe', `${BRAND.stateDir}/config.json`])(
    'lists the root’s files beside many %s in folders below its configuration folders',
    (below) => {
      for (const config of ['.github', '.claude', '.claude/skills']) {
        const tally = findingTally(1);
        for (const name of ['!0', '!1']) tally.add(hook(1, { file: `${config}/${name}/${below}` }));
        tally.add(hook(1, { file: '.claude/skills/a/SKILL.md' }));
        expect(tally.listing().findings[0]?.file).toBe('.claude/skills/a/SKILL.md');
      }
    },
  );

  it('ranks .claude/CLAUDE.md with the root’s files', () => {
    const tally = findingTally(1);
    for (const file of ['!a/.mcp.json', '.claude/CLAUDE.md']) tally.add(hook(1, { file }));
    expect(tally.listing().findings[0]?.file).toBe('.claude/CLAUDE.md');
  });

  it('is not complete as soon as one place was not checked, and caps and counts those too', () => {
    const tally = findingTally(2);
    expect(tally.listing().complete).toBe(true);
    for (const file of ['c', 'a', 'b']) tally.skip(gap(file));
    const { complete, counts, notChecked } = tally.listing();
    expect(complete).toBe(false);
    expect(counts.notChecked).toBe(3);
    expect(notChecked.map(({ file }) => file)).toEqual(['a', 'b']);
  });

  it('holds no raw path of the folder', () => {
    const tally = findingTally();
    const raw = 'a\u001b[2K\u202e\nNothing found.';
    tally.add(hook(1, { file: raw }));
    tally.add(hook(1, { file: `${TOKEN}/${SETTINGS}` }));
    tally.skip(gap(raw));
    const { findings, notChecked } = tally.listing();
    const paths = [...findings, ...notChecked].map(({ file }) => file);
    const shown = String.raw`"a\u001b[2K\u202e\nNothing found."`;
    expect(paths).toEqual([shown, '(not shown: it looks like a secret)', shown]);
  });

  it('gives a finding without text no text, and one with text what was left out', () => {
    const tally = findingTally();
    tally.add(hook(1));
    tally.add(hook(2, { text: { text: 'abc', cut: 7 } }));
    tally.add(hook(3, { text: shownText('curl https://example.test/a;b') }));
    expect(tally.listing().findings).toMatchObject([
      { line: 1, text: null, cut: 0, hidesCommand: false },
      { line: 2, text: 'abc', cut: 7, hidesCommand: false },
      { line: 3, cut: 4, hidesCommand: true },
    ]);
  });
});
