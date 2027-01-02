import { describe, expect, it } from 'vitest';
import { BUILT, UNBUILT } from '../src/cli/look/banner.js';
import { page } from '../src/cli/look/lines.js';
import type { Theme } from '../src/cli/look/theme.js';
import { type Ready, readyBlocks } from '../src/cli/setup-ready.js';
import { planPage, type PlanWords, sizeGate, type Written, writingGate } from '../src/cli/setup-screens.js';
import { BRAND } from '../src/core/brand.js';
import type { PathSummary } from '../src/core/plan-summary.js';
import { sidecarPath } from '../src/core/sidecar.js';
import { KIT } from './init-helpers.js';
import { colourTheme, plainTheme } from './look-helpers.js';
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
  '.gitignore',
  '.claude/hooks/guard-bash.mjs',
  ...numbered('.claude/skills', 16),
  ...numbered('docs', 6),
]);
const MIXED = [
  ...FRESH,
  ...inGroup('modify', ['README.md', '.gitattributes']),
  ...inGroup('conflict', ['docs/architecture.md']),
  ...inGroup('skip', ['docs/glossary.md']),
  removed('.claude/rules/old.md'),
];

const WORDS: PlanWords = {
  isNamed: false,
  found: 'TypeScript and JavaScript, medium',
  records: BRAND.stateDir,
};
const plan =
  (files: readonly PathSummary[], words: Partial<PlanWords> = {}) =>
  (theme: Theme): string =>
    page(...planPage(theme, files, { ...WORDS, ...words }, BRAND));
const NO_GIT = 'not used here yet; type git init to be able to undo later changes';
const HOOKS =
  'yours in .claude/settings.json (PreToolUse, Stop) stay, and ours run beside them. Remove any of yours that do the same.';
const OWN_RULES =
  'Claude already reads about 9,700 tokens of your rules at every start. We add about 1,800, or about 1,400 with the size small.';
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
    { label: 'Build your first feature: type in Claude Code', command: '/start' },
  ],
  sidecars: [],
  more: [],
  tools: [],
  backup: undefined,
  namesExtras: true,
};
const WAITING: Ready = {
  ...READY,
  sidecars: ['docs/architecture.md', 'CLAUDE.md', '.claude/settings.json'].map((file) =>
    sidecarPath(file, BRAND),
  ),
  more: ['Install what the new eslint.config.mjs needs: npm install --save-dev eslint'],
  tools: [KIT.compose.superpowers, KIT.compose.specKit],
  backup: `${BRAND.stateDir}/local/backup/20270102T052534710Z-0d834caa`,
  namesExtras: false,
};

checkScreens({
  'setup-size': (theme) => page(sizeGate(theme, 'webshop', BRAND)),
  'setup-plan': plan(FRESH),
  'setup-plan-no-git': plan(FRESH, { isNamed: true, git: NO_GIT }),
  'setup-plan-mixed': plan(MIXED),
  'setup-plan-hooks': plan(FRESH, { hooks: HOOKS }),
  'setup-plan-own-rules': plan(FRESH, { ownRules: OWN_RULES }),
  'setup-writing': (theme) =>
    page(
      writingGate(
        theme,
        { building: UNBUILT, done: 3, label: '.claude/settings.json' },
        { folder: 'webshop', files: 28, replaced: 2, waiting: 0 },
        BRAND,
      ),
    ),
  'setup-ready': ended({ folder: 'webshop', files: 28, replaced: 0, waiting: 0 }, READY),
  'setup-ready-records': ended({ folder: 'webshop', files: 0, replaced: 0, waiting: 0 }, READY),
  'setup-ready-waiting': ended({ folder: 'webshop', files: 28, replaced: 2, waiting: 3 }, WAITING),
});

/** Every file of a user that setup adds lines to, and a skill of each of these names. */
const TOUCHED = [
  ...['.claude/settings.json', '.gitattributes', '.gitignore', '.prettierignore'],
  ...['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'],
];
const BESIDE = ['.agents/skills/why/SKILL.md', '.claude/skills/why/SKILL.md'];

describe('the height of the screens', () => {
  const heightOf = (text: string): number => text.split('\n').length;
  const QUESTION = 7;

  it('lets the longest plan and its question fit a window of 24 rows and 80 columns', () => {
    const many = [...MIXED, ...inGroup('modify', TOUCHED), ...inGroup('conflict', BESIDE)];
    const height = heightOf(plan(many, { isNamed: false, git: NO_GIT })(plainTheme(80)));
    expect(height + QUESTION).toBeLessThan(24);
  });

  it('names what waits for a decision before the commit', () => {
    const written = { folder: 'webshop', files: 28, replaced: 2, waiting: 3 };
    const screen = ended(written, WAITING)(plainTheme(80));
    expect(screen.indexOf('Our new version')).toBeGreaterThan(0);
    expect(screen.indexOf('Our new version')).toBeLessThan(screen.indexOf('git add -A'));
  });

  it('keeps the word that it is ready and every step in such a window', () => {
    const screen = ended({ folder: 'webshop', files: 28, replaced: 0, waiting: 0 }, READY)(plainTheme(80));
    const last = screen.split('\n').slice(-23).join('\n');
    expect(last).toContain('webshop is ready.');
  });

  it('keeps the whole arch in such a window, also where setup changed files that were there', () => {
    const backup = `${BRAND.stateDir}/local/backup/20270102T052534710Z-0d834caa`;
    const written = { folder: 'webshop', files: 28, replaced: 2, waiting: 0 };
    const screen = ended(written, { ...READY, backup })(colourTheme(80));
    const above = screen.split('\n').slice(0, -24);
    expect(above.filter((line) => line.trim() !== '')).toEqual([]);
  });
});

describe('the plan', () => {
  const rowsOf = (files: readonly PathSummary[]): string[] =>
    plan(files)(plainTheme(80))
      .split('\n')
      .slice(2)
      .filter((line) => line !== '');

  it('never takes more than twelve rows, and counts every new file it leaves out', () => {
    const shown = rowsOf([...FRESH, ...inGroup('modify', TOUCHED.slice(0, 6))]);
    expect(shown.length).toBe(12);
    expect(shown.join('\n')).toMatch(/and 23 more new files/);
  });

  it('names every file of the user, however many there are', () => {
    const yours = [...TOUCHED, ...BESIDE, 'mine.md'];
    const shown = rowsOf([
      ...FRESH,
      ...inGroup('modify', TOUCHED),
      ...inGroup('conflict', BESIDE),
      removed('mine.md'),
    ]).join(' ');
    for (const file of yours) expect(shown).toContain(file);
    expect(shown).toMatch(/and 23 more new files/);
  });

  it('shows what touches the files of the user before more of its own new ones', () => {
    const own = ['a', 'b', 'c', 'd', 'e'].flatMap((folder) => numbered(folder, 2));
    const shown = rowsOf([...inGroup('create', own), removed('mine.md'), ...inGroup('conflict', ['x.md'])]);
    expect(shown.join('\n')).toMatch(/Gone +mine\.md/);
    expect(shown.join('\n')).toMatch(/Kept +x\.md: yours stays, ours is next to it/);
  });

  it('promises guards and commands only where it brings them', () => {
    const shown = rowsOf(inGroup('create', numbered('.claude', 3))).join('\n');
    expect(shown).toMatch(/3 files in \.claude\/$/m);
    expect(rowsOf(FRESH).join('\n')).toContain('17 files in .claude/: guards and commands');
  });
});

const IN_EACH_GROUP = (['create', 'modify', 'conflict'] as const).flatMap((group) => inGroup(group, [NASTY]));
const HOSTILE = [...IN_EACH_GROUP, removed(NASTY)];

checkHostile({
  'setup-size': (theme) => page(sizeGate(theme, NASTY, BRAND)),
  'setup-plan': plan(HOSTILE),
  'setup-writing': (theme) =>
    page(
      writingGate(
        theme,
        { building: UNBUILT, done: 1, label: NASTY },
        { folder: NASTY, files: 2, replaced: 1, waiting: 0 },
        BRAND,
      ),
    ),
  'setup-ready': ended(
    { folder: NASTY, files: 1, replaced: 1, waiting: 1 },
    { ...WAITING, sidecars: [sidecarPath(NASTY, BRAND)] },
  ),
});
