import { describe, expect, it } from 'vitest';
import { BUILT, UNBUILT } from '../src/cli/look/banner.js';
import { page } from '../src/cli/look/lines.js';
import type { Theme } from '../src/cli/look/theme.js';
import { type Ready, readyBlocks } from '../src/cli/setup-ready.js';
import { planGate, sizeGate, type Written, writingGate } from '../src/cli/setup-screens.js';
import { BRAND } from '../src/core/brand.js';
import { CODE_INTELLIGENCE } from '../src/core/code-intelligence.js';
import type { PathSummary } from '../src/core/plan-summary.js';
import { KIT } from './init-helpers.js';
import { plainTheme } from './look-helpers.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';

const inGroup = (group: PathSummary['group'], paths: readonly string[]): PathSummary[] =>
  paths.map((path) => ({ path, group, ops: [] }));
const numbered = (folder: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${folder}/file-${String(i)}.md`);
const removed = (path: string): PathSummary => ({
  path,
  group: 'modify',
  ops: [{ kind: 'delete', path, reason: 'left out' }],
});

const FRESH = inGroup('create', [
  'CLAUDE.md',
  'AGENTS.md',
  ...numbered('.claude', 17),
  ...numbered('docs', 6),
]);
const MIXED = [
  ...FRESH,
  ...inGroup('modify', ['CLAUDE.md', '.gitignore']),
  ...inGroup('conflict', ['docs/architecture.md']),
  ...inGroup('skip', ['docs/glossary.md']),
  removed('.claude/rules/old.md'),
];

const plan =
  (files: readonly PathSummary[]) =>
  (theme: Theme): string =>
    page(planGate(theme, files, BRAND));
const ended =
  (written: Written, ready: Ready) =>
  (theme: Theme): string =>
    page(
      writingGate(theme, { building: BUILT, done: written.files, label: '' }, written, BRAND),
      ...readyBlocks(theme, ready, BRAND),
    );

const READY: Ready = {
  steps: [
    { label: 'Commit', command: 'git add -A && git commit -m "Add it"' },
    { label: 'Start Claude Code, or start it again if it is open', command: 'claude' },
    { label: 'Type in Claude Code', command: '/start' },
  ],
  waiting: [],
  waitingJson: [],
  more: [],
  tools: [],
  languages: CODE_INTELLIGENCE.filter(({ language }) => language.startsWith('TypeScript')),
  offersSandbox: true,
  offersTools: true,
};
const WAITING: Ready = {
  ...READY,
  waiting: [
    { file: 'docs/architecture.md', isChanged: false },
    { file: 'CLAUDE.md', isChanged: true },
  ],
  waitingJson: [`.claude/settings.json${BRAND.sidecarSuffix}`],
  more: [`A backup of what changed is in ${BRAND.stateDir}/local/backup/20270102T052534710Z-0d834caa.`],
  tools: [KIT.compose.superpowers, KIT.compose.specKit],
  languages: [],
  offersSandbox: false,
  offersTools: false,
};

checkScreens({
  'setup-size': (theme) => page(sizeGate(theme, BRAND)),
  'setup-plan': plan(FRESH),
  'setup-plan-mixed': plan(MIXED),
  'setup-writing': (theme) =>
    page(
      writingGate(
        theme,
        { building: UNBUILT, done: 3, label: '.claude/settings.json' },
        { files: 28, replaced: 2, waiting: 0 },
        BRAND,
      ),
    ),
  'setup-ready': ended({ files: 28, replaced: 0, waiting: 0 }, READY),
  'setup-ready-waiting': ended({ files: 28, replaced: 2, waiting: 3 }, WAITING),
});

describe('the plan', () => {
  const rowsOf = (files: readonly PathSummary[]): string[] =>
    plan(files)(plainTheme(80))
      .split('\n')
      .filter((line) => /^ +#{5} +[^ #]/.test(line));

  it('never takes more than ten rows, and counts every file it leaves out', () => {
    const yours = inGroup('modify', numbered('src', 30));
    const shown = rowsOf([...FRESH, ...yours]);
    expect(shown.length).toBe(10);
    expect(shown.join('\n')).toMatch(/and 26 more files/);
  });

  it('shows what touches the files of the user before more of its own new ones', () => {
    const own = ['a', 'b', 'c', 'd', 'e'].flatMap((folder) => numbered(folder, 2));
    const shown = rowsOf([...inGroup('create', own), removed('mine.md'), ...inGroup('conflict', ['x.md'])]);
    expect(shown.join('\n')).toMatch(/removes +mine\.md/);
    expect(shown.join('\n')).toMatch(/beside +x\.md, yours stays/);
  });
});

const IN_EACH_GROUP = (['create', 'modify', 'conflict'] as const).flatMap((group) => inGroup(group, [NASTY]));

checkHostile({
  'setup-plan': plan([...IN_EACH_GROUP, removed(NASTY)]),
  'setup-writing': (theme) =>
    page(
      writingGate(
        theme,
        { building: UNBUILT, done: 1, label: NASTY },
        { files: 2, replaced: 1, waiting: 0 },
        BRAND,
      ),
    ),
  'setup-ready': ended(
    { files: 1, replaced: 1, waiting: 1 },
    { ...WAITING, waiting: [{ file: NASTY, isChanged: true }] },
  ),
});
