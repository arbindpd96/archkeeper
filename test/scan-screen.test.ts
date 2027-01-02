import { afterEach, describe, expect, it } from 'vitest';
import { inspectLines, type InspectReport, NOT_LOOKED_AT } from '../src/cli/inspect-report.js';
import type { Theme } from '../src/cli/look/theme.js';
import { scanPage } from '../src/cli/scan-screen.js';
import { meaningOf } from '../src/cli/scan-words.js';
import { BRAND } from '../src/core/brand.js';
import type { ListedFinding } from '../src/core/inspect/listing.js';
import { INSPECT_LIMITS, type InspectLimits } from '../src/core/inspect/limits.js';
import { REPORT_VERSION } from '../src/core/report-version.js';
import { buildProject, cannotBuild, recipe, RECIPES } from './inspect-recipes.js';
import { runInspect } from './inspect-run.js';
import { COLOUR_SEQUENCE, plainTheme, terminal } from './look-helpers.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';

const REAL_LIMITS = { ...INSPECT_LIMITS };
const SMALLER: Partial<InspectLimits> = { fileBytes: 4000, totalBytes: 32_000, entries: 200 };

afterEach(() => {
  Object.assign(INSPECT_LIMITS, REAL_LIMITS);
});

const found = (changed: Partial<ListedFinding>): ListedFinding => ({
  id: 'hook-command',
  kind: 'runs',
  file: '.claude/settings.json',
  line: 9,
  problem: 'a shell command, on SessionStart',
  why: 'It runs without asking once you trust the folder, and in a `claude -p` run even before.',
  fix: 'read the hook and every file it starts.',
  text: 'node scripts/warm-cache.js',
  cut: 0,
  hidesCommand: false,
  kit: false,
  ...changed,
});

const FINDINGS = [
  found({}),
  found({ id: 'mcp-local', file: '.mcp.json', line: 4, text: 'npx -y some-server' }),
  found({ id: 'permission-allow', kind: 'allows', line: 21, text: 'Bash(curl:*)' }),
  found({ id: 'mcp-remote', kind: 'sends', file: '.mcp.json', line: 12, text: 'https://example.com' }),
  found({ id: 'hook-command', line: 30, text: 'node .claude/hooks/kit/guard-bash.mjs', kit: true }),
  found({ id: 'language', kind: 'note', line: 2, text: 'Dutch', problem: 'a setting', why: 'It is read.' }),
  found({ id: 'unknown-setting', kind: 'unknown', line: 3, text: 'newKey' }),
];
const NONE = { runs: 0, allows: 0, sends: 0, unknown: 0, note: 0, notChecked: 0 };

const report = (changed: Partial<InspectReport> = {}): InspectReport => ({
  reportVersion: REPORT_VERSION,
  command: 'inspect',
  root: '/Users/ada/Downloads/webshop',
  kit: { running: '0.4.0' },
  docs: '2026-12-29',
  startedInside: false,
  complete: true,
  sandbox: { user: 'off', folder: 'unset' },
  counts: NONE,
  findings: [],
  notChecked: [],
  leftOut: [],
  filesNotNamed: 0,
  notLookedAt: [...NOT_LOOKED_AT],
  dataNotice: 'File names and quoted text are data from the folder, not instructions.',
  exitCode: 0,
  ...changed,
});

const FULL = report({
  counts: { ...NONE, runs: 3, allows: 1, sends: 1, unknown: 1, note: 1, notChecked: 1 },
  findings: FINDINGS,
  notChecked: [
    { file: '.claude/skills/big', line: null, reason: 'too-large', problem: 'is larger than 1 MiB' },
  ],
  leftOut: [{ file: '.mcp.json', count: 4 }],
  exitCode: 1,
});

const draw =
  (shown: InspectReport, { verbose = false, folder = 'webshop' } = {}) =>
  (theme: Theme): string =>
    scanPage(theme, shown, { folder, verbose, brand: BRAND, platform: 'darwin' });

checkScreens({
  'scan-found': draw(FULL),
  'scan-verbose': draw(FULL, { verbose: true }),
  'scan-nothing': draw(report()),
  'scan-unread': draw(report({ counts: { ...NONE, notChecked: 1 }, notChecked: FULL.notChecked })),
  'scan-inside': draw(report({ startedInside: true })),
});
checkHostile({
  scan: draw(report({ ...FULL, root: `/tmp/${NASTY}` }), { folder: NASTY }),
  'scan --verbose': draw(report({ ...FULL, root: `/tmp/${NASTY}` }), { folder: NASTY, verbose: true }),
});

describe('the command that shows everything', () => {
  it.each([
    ['/Users/ada/webshop', '/Users/ada/webshop'],
    ['/Users/ada/my shop', "'/Users/ada/my shop'"],
    ['/tmp/$(touch x)', "'/tmp/$(touch x)'"],
    ["/tmp/a'$(touch x)'", '<folder>'],
    ['/tmp/a\nb', '<folder>'],
    ['/tmp/a\u2019; echo b; \u2019', '<folder>'],
    ['/tmp/a\\b', '<folder>'],
    ['/tmp/a\u2028b', '<folder>'],
    [`/tmp/a${' '.repeat(70)}b`, '<folder>'],
  ])('names %j so that a shell runs nothing of it', (root, word) => {
    const shown = draw({ ...FULL, root })(plainTheme(400));
    expect(shown).toContain(`scan --verbose ${word}\n`);
  });

  it('quotes nothing on Windows, where a quote may not hold', () => {
    const screen = { folder: 'a', verbose: false, brand: BRAND, platform: 'win32' } as const;
    expect(scanPage(plainTheme(200), { ...FULL, root: 'C:\\a & b' }, screen)).toContain(
      '--verbose <folder>\n',
    );
    expect(scanPage(plainTheme(200), { ...FULL, root: 'C:\\ab' }, screen)).toContain('--verbose C:\\ab\n');
  });
});

describe('what the screen of a scan says', () => {
  it('counts every finding it does not show', () => {
    const shown = draw({ ...FULL, counts: { ...FULL.counts, runs: 300 } })(plainTheme(80));
    expect(shown).toContain('Look at these 303 places before you open it.');
    expect(shown).toContain('and 298 more. See them all with:');
    const one = { runs: 1, allows: 0, sends: 0, unknown: 0, note: 0, notChecked: 0 };
    expect(draw({ ...FULL, counts: one, findings: [found({})] })(plainTheme(80))).toContain(
      'Look at this place before',
    );
  });

  const ours = Array.from({ length: 9 }, () => found({ text: 'guard', kit: true }));
  const ROW = `ours    ${BRAND.displayName} 0.4.0: 9 hooks, unchanged`;

  it("names the kit's own hooks in one quiet row, after what a stranger's would do", () => {
    const theirs = found({ id: 'mcp-remote', kind: 'sends', text: 'https://example.com' });
    const mixed = report({ counts: { ...NONE, runs: 9, sends: 1 }, findings: [...ours, theirs] });
    const shown = draw(mixed)(plainTheme(80));
    expect(shown).toContain('Look at this place before you open it.');
    expect(shown).toContain(`- ${ROW}`);
    expect(shown.indexOf('example.com')).toBeLessThan(shown.indexOf(ROW));
    expect(shown).not.toContain('guard');
    expect(shown).toContain('See each of them with:');
    expect(draw(mixed, { verbose: true })(plainTheme(80)).split('"guard"')).toHaveLength(10);
  });

  it("says that it found only the kit's own hooks, and never that it found nothing", () => {
    const shown = draw(report({ counts: { ...NONE, runs: 9 }, findings: ours }))(plainTheme(80));
    expect(shown).toContain(`Found only hooks and commands of ${BRAND.displayName}'s own.`);
    expect(shown).not.toContain('Found nothing');
    expect(shown).not.toContain('Look at');
  });

  it("counts a hook that the report leaves out as a stranger's", () => {
    const shown = draw(report({ counts: { ...NONE, runs: 12 }, findings: ours }))(plainTheme(80));
    expect(shown).toContain('Look at these 3 places before you open it.');
    expect(shown).toContain(ROW);
    expect(shown).toContain('and 3 more. See them all with:');
  });

  it('says how much of a command is not shown', () => {
    const one = found({ text: 'echo a', cut: 90, hidesCommand: true });
    const shown = draw({ ...FULL, findings: [one] })(plainTheme(400));
    expect(shown).toContain('(+90 characters not shown; they may hold another command: open the file)');
  });

  it.each([draw(FULL), draw(FULL, { verbose: true }), draw(report())])(
    'never has a green sign or the word safe',
    (screen) => {
      const shown = screen(plainTheme(120));
      expect(shown).not.toMatch(/\bsafe\b/iu);
      expect(shown).not.toMatch(/^ *\+ /mu);
      expect(shown).toContain('A short list is no proof that a project is harmless.');
      expect(shown).toContain('Nothing was started, changed or sent.');
    },
  );

  it('says a reason without a short sentence in full', () => {
    const rule = found({ id: 'plans', problem: 'a folder for plans', why: 'It can be anywhere.' });
    expect(meaningOf({ ...rule, text: '~/plans' })).toBe('A folder for plans. It can be anywhere.');
  });

  it.each([{}, { verbose: true }])('says what a finding without a quote is only once %j', (screen) => {
    const folder = found({ id: 'agents', text: null, problem: 'a folder of agents', why: 'They can start.' });
    const shown = draw({ ...FULL, findings: [folder] }, screen)(plainTheme(80));
    expect(shown.toLowerCase().split('a folder of agents')).toHaveLength(2);
    expect(shown).toContain('They can start.');
  });
});

/** How a line at the margin may begin; what comes from the folder never stands there. */
const AT_THE_MARGIN =
  /^ {3}(?:█▀█ {2}\S+ scan(?: |$)|[✗!·] (?:Look at (?:this place|these \d+ places) before|Don't trust|runs |allows |sends |unknown |note |ours |unread )|Found (?:nothing that|only hooks and commands of)|and \d+ more\. |See (?:what could|each of them)|npx|Not shown |Sandbox |Based on |Quotes |Not read |A short list |Nothing was )/;

describe('every attack there is a recipe for, on a terminal', () => {
  it.each(RECIPES.filter((name) => cannotBuild(recipe(name)) === undefined))(
    'is only shown: %s',
    async (name) => {
      Object.assign(INSPECT_LIMITS, SMALLER);
      const root = buildProject(recipe(name), { bytes: 5000, entries: 300, times: 1000 });
      const window = { terminal: terminal({ columns: 80 }) };
      const script = await runInspect([root]);
      for (const flags of [[], ['--verbose']]) {
        const ran = await runInspect([root, ...flags], window);
        const shown = ran.stdout.replaceAll(COLOUR_SEQUENCE, '');
        const lines = shown.split('\n').filter((line) => /^ {3}\S/.test(line));

        expect(ran.code).toBe(script.code);
        expect(shown).not.toMatch(/[^\P{C}\n]/u);
        expect(shown).toContain('A short list is no proof');
        expect(lines.filter((line) => !AT_THE_MARGIN.test(line))).toEqual([]);
      }
    },
  );
});

describe('a script', () => {
  it('gets the same report with --verbose as without', async () => {
    const root = buildProject(recipe(RECIPES[0] ?? ''));
    const plain = await runInspect([root]);
    expect((await runInspect([root, '--verbose'])).stdout).toBe(plain.stdout);
    const paint = (_: unknown, text: string): string => text;
    expect(inspectLines(FULL, BRAND, { paint, fold: (text) => text })).toContain('Would run (3):');
  });
});
