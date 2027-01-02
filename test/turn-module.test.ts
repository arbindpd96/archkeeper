import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WATCHED } from '../src/hooks/runtime/turn/who-wrote.js';
import {
  initialisedProject,
  KIT,
  moduleContent,
  moduleEntries,
  renderedKit,
  runInit,
  runModules,
  runUninstall,
  runUpdate,
} from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, configure, edit, LOCK, OWN_STOP_HOOKS, read, SETTINGS } from './update-helpers.js';

const manifest = KIT.modules.get('turn')?.manifest;
const hookFile = (name: string): string => `${TEST_BRAND.hookDir}/${name}.mjs`;
const TURN = hookFile('turn-checks');
const OLD_HOOKS = ['proof-stop', 'stop-check'];

const has = (dir: string, file: string): boolean => existsSync(path.join(dir, file));
const modulesOf = (dir: string): string[] => (JSON.parse(read(dir, LOCK)) as { modules: string[] }).modules;

/** How often each hook bundle is registered in the project's settings, by its name. */
function registered(dir: string): Record<string, number> {
  const names = [...read(dir, SETTINGS).matchAll(/([a-z-]+)\.mjs"/gu)].map(([, name]) => name ?? '');
  return Object.fromEntries(
    [...new Set(names)].map((name) => [name, names.filter((one) => one === name).length]),
  );
}

describe('the turn module', () => {
  it('registers one program after each shell command and edit, and at the end of a turn', () => {
    expect(
      manifest?.hooks.map(({ event, matcher, script, timeout }) => [event, matcher, script, timeout]),
    ).toEqual([
      ['PostToolUse', WATCHED, 'dist/hooks/turn-checks.mjs', 10],
      ['PostToolUseFailure', 'Bash|PowerShell', 'dist/hooks/turn-checks.mjs', 10],
      ['Stop', undefined, 'dist/hooks/turn-checks.mjs', 600],
    ]);
    expect(moduleEntries(renderedKit(['base', 'turn']), 'turn')).toEqual([
      [TURN, 'owned', ''],
      [SETTINGS, 'json', ''],
    ]);
  });

  it('lets Claude go on while it notes a command that passed, and waits where it may have to speak', () => {
    const settings = JSON.parse(moduleContent(renderedKit(['base', 'turn']), 'turn', SETTINGS)) as {
      hooks: Record<string, { hooks: { async?: boolean }[] }[]>;
    };
    const inBackground = Object.entries(settings.hooks).map(([event, [group]]) => [
      event,
      group?.hooks[0]?.async,
    ]);
    expect(inBackground).toEqual([
      ['PostToolUse', true],
      ['PostToolUseFailure', undefined],
      ['Stop', undefined],
    ]);
  });

  it('is no part to turn on or off, and no name that a typing error is sent to', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'small'] });
    const before = read(dir, CONFIG);
    for (const word of ['on', 'off']) {
      const { code, stderr } = await runModules(dir, [word, 'turn', '--yes']);
      expect(code).toBe(1);
      expect(stderr).toContain('turn is no part of its own');
      expect(stderr).toContain('with these parts: feature-memory, proof, stop-check');
    }
    const { stderr } = await runModules(dir, ['on', 'tun', '--yes']);
    expect(stderr).toMatch(/the closest are (?!.*\bturn\b)/);
    const unknown = await runInit(dir, ['--yes', '--parts', '+nonsense']);
    expect(unknown.stderr).toMatch(/with one of (?!.*\bturn\b)/);
    expect(read(dir, CONFIG)).toBe(before);
  });

  it.each(['add', 'remove'])(
    'leaves modules.%s, where somebody wrote it, when it is turned off',
    async (list) => {
      const dir = await initialisedProject({ args: ['--preset', 'small'] });
      configure(dir, { modules: { add: [], remove: [], [list]: ['turn'] } });
      expect((await runModules(dir, ['off', 'turn', '--yes'])).code).toBe(0);
      expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ modules: { add: [], remove: [] } });
      expect(registered(dir)).toMatchObject({ 'turn-checks': 3 });
    },
  );

  it('comes back without a question with a part that needs it', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'small', '--modules=-proof,-feature-memory'] });
    configure(dir, { modules: { add: [], remove: ['proof', 'feature-memory', 'turn'] } });
    expect((await runModules(dir, ['on', 'proof', '--yes'])).stdout).not.toContain('needs turn');
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({
      modules: { add: ['proof'], remove: ['feature-memory'] },
    });
    expect(registered(dir)).toMatchObject({ 'turn-checks': 3 });
  });

  it('stops nothing where modules.remove names it by hand, and stays while a part needs it', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'small'] });
    configure(dir, { modules: { add: [], remove: ['turn'] } });
    const { code, stderr } = await runUpdate(dir, ['--yes']);
    expect(code, stderr).toBe(0);
    expect(registered(dir)).toMatchObject({ 'turn-checks': 3 });
  });

  it('is offered with its parts when --restore names its file while it is off', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'small', '--modules=-proof,-feature-memory'] });
    const { code, stderr } = await runUpdate(dir, ['--restore', TURN, '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain('belongs to turn, which is off');
    expect(stderr).toContain('with these parts: feature-memory, proof, stop-check');
    expect(stderr).not.toContain('parts on turn');
  });

  it.each([[[]], [['turn']]])('goes with the last part that needs it, with modules.add %j', async (add) => {
    const dir = await initialisedProject({ args: ['--preset', 'small'] });
    configure(dir, { modules: { add, remove: [] } });
    expect((await runModules(dir, ['disable', 'proof', '--yes'])).code).toBe(0);
    expect(has(dir, TURN)).toBe(true);
    expect((await runModules(dir, ['disable', 'feature-memory', '--yes'])).code).toBe(0);
    expect(has(dir, TURN)).toBe(false);
    expect(registered(dir)).not.toHaveProperty('turn-checks');
  });

  it('goes with uninstall', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'full'] });
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect([has(dir, TURN), has(dir, SETTINGS)]).toEqual([false, false]);
  });
});

describe('an update from a kit whose parts had Stop hooks of their own', () => {
  it('puts one program in their place, and is done', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'full'], catalog: OWN_STOP_HOOKS });
    expect(registered(dir)).toMatchObject({ 'proof-stop': 1, 'stop-check': 1 });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(registered(dir)).toMatchObject({ 'turn-checks': 3 });
    for (const name of OLD_HOOKS) {
      expect(registered(dir)).not.toHaveProperty(name);
      expect(has(dir, hookFile(name)), name).toBe(false);
    }
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it('keeps a part off that the project turned off', async () => {
    const dir = await initialisedProject({ args: ['--modules=-proof'], catalog: OWN_STOP_HOOKS });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(modulesOf(dir)).toContain('turn');
    expect(modulesOf(dir)).not.toContain('proof');
    expect(read(dir, 'AGENTS.md')).not.toContain('## Prove it works');
  });

  it('keeps an old registration the user changed, with its file, and says so', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'full'], catalog: OWN_STOP_HOOKS });
    edit(dir, SETTINGS, (text) => text.replace('"timeout": 600', '"timeout": 120'));
    const { code, stdout } = await runUpdate(dir, ['--yes']);
    expect(code).toBe(0);
    expect(registered(dir)).toMatchObject({ 'stop-check': 1, 'turn-checks': 3 });
    expect(has(dir, hookFile('stop-check'))).toBe(true);
    expect(stdout).toContain(
      `${hookFile('stop-check')}: the kit no longer writes it, but a hook registration`,
    );
  });
});
