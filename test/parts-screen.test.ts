import { describe, expect, it } from 'vitest';
import type { Theme } from '../src/cli/look/theme.js';
import { partsOf } from '../src/core/parts.js';
import { type PartsFacts, partsPage } from '../src/cli/parts-screen.js';
import { BRAND } from '../src/core/brand.js';
import { fixtureCopy } from './helpers.js';
import { KIT, runModules } from './init-helpers.js';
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
    parts: FACTS.parts.slice(0, 3).map((part) => ({ ...part, on: false })),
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

  it('is for a person at a terminal, and a script keeps the plain list', async () => {
    const dir = await project('medium');
    const screen = await runModules(dir, [], { interactive: true });
    const script = await runModules(dir);
    const yes = await runModules(dir, ['--yes'], { interactive: true });
    expect(screen.stdout).toContain('Turn one on or off with:');
    expect(script.stdout).not.toContain('Turn one on or off with:');
    expect(yes.stdout).toBe(screen.stdout);
  });

  it('says what to run where nothing is set up', async () => {
    const { stdout, code } = await runModules(fixtureCopy('ts-app').dir, [], { interactive: true });
    expect(code).toBe(0);
    expect(stdout).toContain('Not set up here yet. Run:');
  });
});
