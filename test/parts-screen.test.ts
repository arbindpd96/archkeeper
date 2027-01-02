import { describe, expect, it } from 'vitest';
import type { Theme } from '../src/cli/look/theme.js';
import { partsOf } from '../src/core/parts.js';
import { type PartsFacts, partsPage } from '../src/cli/parts-screen.js';
import { BRAND } from '../src/core/brand.js';
import { fixtureCopy } from './helpers.js';
import { npxLine } from '../src/core/command-words.js';
import { KIT, runModules, unfolded } from './init-helpers.js';
import { plainTheme } from './look-helpers.js';
import { project } from './modules-same.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';

const ON = ['base', 'safety', 'knowledge', 'feature-memory', 'typescript-rules'];
const FACTS: PartsFacts = {
  folder: 'webshop',
  isSetUp: true,
  parts: partsOf(KIT).map(({ manifest: { id } }) => ({ id, on: ON.includes(id), description: '' })),
  verbose: false,
};
const noTests = (helps: boolean): PartsFacts => ({
  ...FACTS,
  parts: FACTS.parts
    .filter(({ id }) => id === 'base' || id === 'stop-check')
    .map((part) => ({ ...part, on: true })),
  stopWaits: { helps },
});
const LEFT_OUT = { id: 'format-on-edit', on: false, description: '', reason: 'needs a formatter' };

const draw =
  (facts: PartsFacts) =>
  (theme: Theme): string =>
    partsPage(theme, facts, BRAND);

checkScreens({
  'parts-list': draw(FACTS),
  'parts-no-tests': draw(noTests(true)),
  'parts-no-tests-page': draw(noTests(false)),
  'parts-not-set-up': draw({
    ...FACTS,
    isSetUp: false,
    parts: FACTS.parts.map((part) => ({ ...part, on: false })),
  }),
});
checkHostile({ parts: draw({ ...FACTS, folder: NASTY }) });

describe('the list of parts', () => {
  it('says why a part is left out only with --verbose', () => {
    const facts = { ...FACTS, parts: [LEFT_OUT] };
    expect(draw(facts)(plainTheme(120))).not.toContain('needs a formatter');
    expect(draw({ ...facts, verbose: true })(plainTheme(120))).toContain('Left out: needs a formatter.');
  });

  it('names a part that can be turned on, and never base as one to turn off', () => {
    const shown = draw(FACTS)(plainTheme(80));
    expect(shown).toMatch(/parts on architecture-map$/mu);
    expect(shown).not.toMatch(/parts off base$/mu);
  });

  it('names the rules that are off in one row, and each of them with --verbose', () => {
    const shown = draw(FACTS)(plainTheme(80));
    expect(shown).toMatch(/^ {3}off +other rules +Django, FastAPI, Next\.js, Python, React$/mu);
    expect(shown).not.toContain('django-rules');
    expect(shown).toMatch(/^ {3}on +typescript-rules /mu);
    expect(shown).toContain('(--verbose names every part)');
    const verbose = draw({ ...FACTS, verbose: true })(plainTheme(80));
    for (const id of ['django', 'fastapi', 'nextjs', 'python', 'react']) {
      expect(verbose).toContain(`${id}-rules`);
    }
    expect(verbose).not.toMatch(/other rules|--verbose/u);
  });

  it('keeps the name of a rule that is the only one off', () => {
    const parts = FACTS.parts.map((part) => ({ ...part, on: part.id !== 'react-rules' }));
    const shown = draw({ ...FACTS, parts })(plainTheme(80));
    expect(shown).toMatch(/^ {3}off +react-rules +rules for React$/mu);
    expect(shown).not.toContain('--verbose');
  });

  // In the full size the stop check still waits for a command, which takes two rows more.
  it.each([
    ['small', 0],
    ['medium', 0],
    ['full', 1],
  ] as const)('shows every part in a window of 24 rows with the next prompt: %s', async (size, above) => {
    const { stdout } = await runModules(await project(size), [], { interactive: true });
    const hidden = stdout.split('\n').slice(0, -24);
    expect(hidden.filter((line) => line !== '').length, stdout).toBe(above);
    expect(hidden.join('\n')).not.toMatch(/^ +(?:on|off) /mu);
  });

  it('sets what every part does in one column, on or off', () => {
    const shown = draw(FACTS)(plainTheme(80)).split('\n');
    const starts = shown.flatMap(
      (line) => /^ {3}(?:on|off) +\S+(?: rules)? +(?=\S)/u.exec(line)?.[0].length ?? [],
    );
    expect(starts.length).toBeGreaterThan(10);
    expect(new Set(starts).size).toBe(1);
  });

  it('offers only the way that is left when every part is on', () => {
    const parts = FACTS.parts.map((part) => ({ ...part, on: true }));
    const shown = draw({ ...FACTS, parts })(plainTheme(80));
    expect(shown).toContain('Turn one off with:');
    expect(shown).not.toContain('parts on ');
  });

  it('names a list that holds every part after a name it does not know', async () => {
    const dir = await project('medium');
    const all = npxLine('parts', '--verbose');
    const { stderr } = await runModules(dir, ['on', 'djnago'], { interactive: true });
    expect(unfolded(stderr)).toContain(`to see them all, run ${all}`);
    expect((await runModules(dir, ['--verbose'], { interactive: true })).stdout).toContain('django-rules');
  });

  it('is for a person at a terminal, and a script keeps the plain list', async () => {
    const dir = await project('medium');
    const screen = await runModules(dir, [], { interactive: true });
    const script = await runModules(dir);
    const yes = await runModules(dir, ['--yes'], { interactive: true });
    expect(screen.stdout).toContain('Turn one on or off with');
    expect(script.stdout).not.toContain('Turn one on or off with');
    expect(script.stdout).toContain('django-rules');
    expect(yes.stdout).toBe(screen.stdout);
  });

  it('says what to run where nothing is set up', async () => {
    const { stdout, code } = await runModules(fixtureCopy('ts-app').dir, [], { interactive: true });
    expect(code).toBe(0);
    expect(stdout).toContain(`is not set up here.\n   Set it up:\n   ${npxLine('setup')}\n`);
  });
});
