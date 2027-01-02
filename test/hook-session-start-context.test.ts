import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { preCompact } from '../src/hooks/runtime/memory/pre-compact.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { SNAPSHOT_FILE } from '../src/hooks/runtime/memory/snapshot.js';
import { OVERVIEW_PRESETS, SESSION_START_CAPS } from '../src/hooks/runtime/memory/start-caps.js';
import { fixtureCopy, REPO_ROOT, tempDir, tempRepo, writeFiles } from './helpers.js';
import { contextOf, memoryText } from './hook-helpers.js';
import { runInit } from './init-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const POINTER = `${BRAND.stateDir}/local/active-feature`;
const CONFIG = `${BRAND.stateDir}/config.json`;
const LOGIN = 'docs/features/login/MEMORY.md';
const PRESETS = JSON.parse(readFileSync(path.join(REPO_ROOT, 'modules/presets.json'), 'utf8')) as {
  presets: { name: string; defaults: { sessionStartCap: number } }[];
};
const MAP_PRESETS = (
  JSON.parse(readFileSync(path.join(REPO_ROOT, 'modules/architecture-map/module.json'), 'utf8')) as {
    presets: string[];
  }
).presets;
const WHERE = 'docs/architecture.md has an overview of the project: read it when the task needs it.';
const ARCHITECTURE = '# Map\n\n## Overview\n\nThe app has three layers.\n\n## Index\n\nNot injected.\n';

const SAVED_AT = new Date(Date.now() - 60_000).toISOString();

function snapshotJson(
  status: readonly string[] | null,
  more = 0,
  branch: string | null = 'main',
  savedAt = SAVED_AT,
): string {
  return JSON.stringify({ savedAt, branch, status, more });
}

/** A project of `preset` whose active feature, snapshot and map are each about `size` characters long. */
function projectOf(preset: string, size: number, config = JSON.stringify({ preset })): string {
  const dir = tempDir();
  const long = (word: string): string => `${word} `.repeat(Math.ceil(size / (word.length + 1))).trim();
  writeFiles(dir, {
    ...(config === '' ? {} : { [CONFIG]: config }),
    [POINTER]: 'login\n',
    [LOGIN]: memoryText({ next: long('next'), goal: long('goal'), decisions: [`- ${long('decision')}`] }),
    [SNAPSHOT_FILE]: snapshotJson([' M src/a.ts']),
    'docs/architecture.md': `# Map\n\n## Overview\n\n${long('overview')}\n`,
  });
  return dir;
}

const HEADINGS = [
  '## Next step',
  '## Goal',
  '## Decisions',
  '## Before compaction',
  '## Architecture overview',
];

describe('the SessionStart caps (ADR-0015, ADR-0017)', () => {
  it("equal each preset's cap in modules/presets.json, which a hook bundle cannot read", () => {
    const caps = Object.fromEntries(
      PRESETS.presets.map((preset) => [preset.name, preset.defaults.sessionStartCap]),
    );
    expect(SESSION_START_CAPS).toEqual(caps);
  });

  it('give the architecture Overview to the presets that have the architecture-map module', () => {
    expect([...OVERVIEW_PRESETS].sort()).toEqual([...MAP_PRESETS].sort());
  });

  it.each(Object.entries(SESSION_START_CAPS))(
    'cut %s at %d characters, keeping Next step, Goal, Decisions, the snapshot and the Overview in that order',
    (preset, cap) => {
      for (const size of [100, 400, 1_500, 5_000]) {
        const context = contextOf(projectOf(preset, size), { source: 'compact' });
        expect(context.length).toBeLessThanOrEqual(cap);
        const shown = HEADINGS.filter((heading) => context.includes(heading));
        expect(shown).toEqual(HEADINGS.slice(0, shown.length));
        if (!OVERVIEW_PRESETS.includes(preset)) expect(context).not.toContain('## Architecture overview');
        if (size === 100) expect(shown).toHaveLength(OVERVIEW_PRESETS.includes(preset) ? 5 : 4);
        if (size === 5_000) expect(shown).toEqual(['## Next step']);
      }
    },
  );

  it('sends Claude to the file where the cut takes some of the notes, and not where only the Overview has no room', () => {
    const fully = 'Read that file fully before changing code.';
    for (const [size, cutsNotes] of [
      [300, false],
      [3000, true],
    ] as const) {
      const dir = projectOf('full', size);
      writeFiles(dir, { 'docs/architecture.md': `# Map\n\n## Overview\n\n${'overview '.repeat(900)}\n` });
      const context = contextOf(dir);
      expect(context.endsWith('\n…(truncated)'), String(size)).toBe(cutsNotes);
      expect(context.endsWith(WHERE), String(size)).toBe(!cutsNotes);
      expect(context).not.toContain('overview overview');
      expect(context.includes(fully), String(size)).toBe(cutsNotes);
      expect(context.includes('can wait until you need it.'), String(size)).toBe(!cutsNotes);
    }
  });

  it('cuts the Next step itself, marking the cut, when it alone is longer than the cap', () => {
    const context = contextOf(projectOf('small', 5_000));
    expect(context).toHaveLength(SESSION_START_CAPS.small);
    expect(context).toMatch(/## Next step\nnext next[\s\S]*\n…\(truncated\)$/);
  });

  it.each([
    ['no config', ''],
    ['a config that is not JSON', '{'],
    ['a config with no preset', '{}'],
    ['an unknown preset', '{"preset":"huge"}'],
  ])('keeps the smallest cap, without the Overview, for %s', (_name, config) => {
    const context = contextOf(projectOf('full', 5_000, config));
    expect(context).toHaveLength(SESSION_START_CAPS.small);
    expect(contextOf(projectOf('full', 100, config))).not.toContain('## Architecture overview');
  });
});

describe('session-start and the architecture Overview (#35)', () => {
  it.each(['medium', 'full'])(
    'adds only the Overview section of docs/architecture.md in %s, last',
    (preset) => {
      const dir = tempDir();
      writeFiles(dir, {
        [CONFIG]: JSON.stringify({ preset }),
        [LOGIN]: memoryText(),
        'docs/architecture.md': ARCHITECTURE,
      });
      const context = contextOf(dir);
      expect(
        context.endsWith('## Architecture overview (docs/architecture.md)\nThe app has three layers.'),
      ).toBe(true);
      expect(context).not.toContain('Not injected.');
    },
  );

  it.each([
    [
      'whole and without its drawing',
      'Two parts.\n\n```mermaid\nflowchart LR\n  a --> b\n```\n\n- The core.\n\n```text\nsrc\n```',
      '## Architecture overview (docs/architecture.md)\nTwo parts.\n\n- The core.\n\n```text\nsrc\n```',
    ],
    ['as one line that says where it is, when it is only a drawing', '~~~ mermaid\na --> b\n```\n~~~', WHERE],
    ['as that line, when the drawing never ends', '```mermaid\na --> b\n\nMore.', WHERE],
  ])('gives the Overview %s', (_how, overview, shown) => {
    const dir = tempDir();
    writeFiles(dir, {
      [CONFIG]: '{"preset":"full"}',
      [LOGIN]: memoryText(),
      'docs/architecture.md': `# Map\n\n## Overview\n\n${overview}\n`,
    });
    const context = contextOf(dir);
    expect(context.endsWith(`\n\n${shown}`), context).toBe(true);
    expect(context).not.toContain('-->');
  });

  it('finds drawings in linear time', () => {
    for (const line of ['```mermaid\n```\n', '```mermaid\n', '~~~mermaid\n```\n', '```mermaid `\n']) {
      const dir = tempDir();
      writeFiles(dir, {
        [CONFIG]: '{"preset":"full"}',
        [LOGIN]: memoryText(),
        'docs/architecture.md': `# Map\n\n## Overview\n\n${line.repeat(40_000)}`,
      });
      const started = processorTime();
      expect(contextOf(dir).endsWith(WHERE)).toBe(true);
      expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
    }
  });

  it("shows the Overview a fresh medium init seeds, the project's stack (#36)", async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'medium'])).code).toBe(0);
    writeFiles(dir, { [CONFIG]: '{"preset":"medium"}', [POINTER]: 'login\n', [LOGIN]: memoryText() });
    expect(contextOf(dir)).toMatch(
      /\n## Architecture overview \(docs\/architecture\.md\)\n- Stack: TypeScript \(npm\)$/,
    );
  });

  it('leaves the Overview out in small, and wherever no feature is active', () => {
    const dir = tempDir();
    writeFiles(dir, {
      [CONFIG]: '{"preset":"small"}',
      [LOGIN]: memoryText(),
      'docs/architecture.md': ARCHITECTURE,
    });
    expect(contextOf(dir)).not.toContain('Architecture overview');
    writeFiles(dir, { [CONFIG]: '{"preset":"full"}', [LOGIN]: memoryText({ status: 'done' }) });
    expect(contextOf(dir)).not.toContain('Architecture overview');
  });
});

describe('session-start and a map without purposes', () => {
  const LINE = 'docs/architecture.md has no purposes yet: offer /map to fill them.';
  const layout = (...rows: string[]): string =>
    `## Layout\n\n| Path   | Purpose |\n| ------ | ------- |\n${rows.join('\n')}\n\n## Entry points\n`;
  const EMPTY = ['a', 'b', 'c', 'd', 'e'].map((name) => `| \`${name}/\` |         |`);

  function said(map: string, config: object = { preset: 'medium' }, source = 'startup'): boolean {
    const dir = tempDir();
    writeFiles(dir, { [CONFIG]: JSON.stringify(config), 'docs/architecture.md': map });
    return contextOf(dir, { source }).includes(LINE);
  }

  it('offers to fill them where none of at least two folders has one', () => {
    expect(said(layout(...EMPTY))).toBe(true);
    expect(said(layout(...EMPTY, '| … and 3 more folders | |'))).toBe(true);
    expect(said(layout(...EMPTY.slice(3)))).toBe(true);
    expect(said(layout(...EMPTY.slice(4)))).toBe(false);
    expect(said(layout(...EMPTY, '| `src/` | Code |'))).toBe(false);
    expect(said(layout('| `src/` | Code |', ...EMPTY))).toBe(false);
  });

  it('offers it for a map with Windows line ends too', () => {
    expect(said(layout(...EMPTY).replaceAll('\n', '\r\n'))).toBe(true);
  });

  it('takes no other table for an empty map, and overlooks no row that is a link', () => {
    const variables = '| Variable | Default |\n| --- | --- |\n| `PORT` | |\n| `HOST` | |\n';
    expect(said(`## Layout\n\n- \`src/\`: the code\n\n${variables}`)).toBe(false);
    expect(said(layout(...EMPTY, '| [docs](docs/) | The pages |'))).toBe(false);
  });

  it('says so neither after compaction, nor without the map or the alerts', () => {
    const off = { preset: 'medium', options: { 'feature-memory': { staleAlerts: false } } };
    expect(said(layout(...EMPTY), undefined, 'compact')).toBe(false);
    expect(said(layout(...EMPTY), { preset: 'small' })).toBe(false);
    expect(said(layout(...EMPTY), off)).toBe(false);
  });

  it('is found in linear time', () => {
    const texts = [layout(...EMPTY.join('\n').repeat(4_000).split('\n')), '|--|--|\n'.repeat(60_000)];
    const started = processorTime();
    for (const text of texts) said(text);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});

describe('session-start after compaction (#35)', () => {
  it('re-injects the pre-compaction snapshot after compaction, and only then', () => {
    const dir = tempRepo({ [LOGIN]: memoryText() });
    writeFiles(dir, { 'src/new.ts': 'export {};\n' });
    preCompact.answer({ payload: { trigger: 'auto' } }, { projectDir: dir, home: tempDir() });
    const after = contextOf(dir, { source: 'compact' });
    expect(after).toContain(`## Before compaction (${SNAPSHOT_FILE})\nSaved `);
    expect(after).toContain('on branch main, with 1 uncommitted path (git status --short):\n?? src/');
    expect(contextOf(dir, { source: 'resume' })).not.toContain('Before compaction');
  });

  it('gives a subagent nothing after its own compaction, and the main conversation its next step', () => {
    const dir = tempDir();
    writeFiles(dir, { [LOGIN]: memoryText(), [SNAPSHOT_FILE]: snapshotJson(['?? a.ts']) });
    const payload = { source: 'compact', agent_id: 'a1', agent_type: 'Explore' };
    const answer = sessionStart.answer({ payload }, { projectDir: dir, home: tempDir() });
    expect(answer).toEqual({ kind: 'done', note: undefined });
    expect(contextOf(dir, { source: 'compact' })).toContain('## Next step\n');
  });

  it('shows at most 20 lines of the snapshot, saying how many more there are', () => {
    const dir = tempDir();
    const status = Array.from({ length: 50 }, (_, index) => `?? f${String(index)}.ts`);
    writeFiles(dir, { [LOGIN]: memoryText(), [SNAPSHOT_FILE]: snapshotJson(status, 7) });
    const section = contextOf(dir, { source: 'compact' }).split('## Before compaction')[1] ?? '';
    const lines = section.trim().split('\n').slice(1);
    expect(lines).toHaveLength(20);
    expect(lines[0]).toBe(
      `Saved ${SAVED_AT} on branch main, with 57 uncommitted paths (git status --short):`,
    );
    expect(lines.at(-1)).toBe('… and 39 more');
  });

  it('says when git could not give the branch or the status, or when nothing was uncommitted', () => {
    const dir = tempDir();
    writeFiles(dir, { [LOGIN]: memoryText(), [SNAPSHOT_FILE]: snapshotJson(null, 0, null) });
    expect(contextOf(dir, { source: 'compact' })).toContain('git could not say the branch or the status.');
    writeFiles(dir, { [SNAPSHOT_FILE]: snapshotJson([], 0, null) });
    expect(contextOf(dir, { source: 'compact' })).toContain('on no branch, with nothing uncommitted.');
  });

  it('adds the snapshot after the one line when no feature is active', () => {
    const dir = tempDir();
    writeFiles(dir, { [SNAPSHOT_FILE]: snapshotJson(['?? a.ts']) });
    const context = contextOf(dir, { source: 'compact' });
    expect(context).toMatch(/^\S+ feature memory: No feature is in progress\.[^\n]*\n\n## Before compaction/);
  });

  it.each([
    'not json',
    '[]',
    '{"savedAt":"yesterday","branch":null,"status":null,"more":0}',
    snapshotJson(['x'], -1),
  ])('ignores a snapshot file that is not a snapshot: %s', (text) => {
    const dir = tempDir();
    writeFiles(dir, { [LOGIN]: memoryText(), [SNAPSHOT_FILE]: text });
    expect(contextOf(dir, { source: 'compact' })).not.toContain('Before compaction');
  });

  it.each([
    ['over 15 minutes ago', -16 * 60_000],
    ['in the future', 60_000],
  ])('ignores a snapshot saved %s, which is not the one this compaction took', (_when, offsetMs) => {
    const dir = tempDir();
    const savedAt = new Date(Date.now() + offsetMs).toISOString();
    writeFiles(dir, {
      [LOGIN]: memoryText(),
      [SNAPSHOT_FILE]: snapshotJson(['?? a.ts'], 0, 'main', savedAt),
    });
    expect(contextOf(dir, { source: 'compact' })).not.toContain('Before compaction');
  });
});
