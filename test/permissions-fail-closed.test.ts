import { describe, expect, it } from 'vitest';
import { claudeFindings } from '../src/cli/doctor-programs.js';
import { ManifestError } from '../src/core/errors.js';
import { loadModule } from '../src/core/loader.js';
import { fixtureCopy } from './helpers.js';
import { KIT, runDoctor, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { memoryReader } from './kit-fixtures.js';
import { configure, edit, read, SETTINGS } from './update-helpers.js';

interface Handler {
  readonly args: readonly string[];
  readonly onFailure?: string;
}
interface Settings {
  readonly hooks?: Readonly<Record<string, readonly { readonly hooks: readonly Handler[] }[]>>;
}

const manifest = KIT.modules.get('permissions')?.manifest;
const GUARDS = ['guard-bash.mjs', 'guard-secrets.mjs'];

async function initialised(...args: string[]): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes', '--preset', 'full', ...args])).code).toBe(0);
  return dir;
}

async function updated(dir: string, preset: string): Promise<void> {
  configure(dir, { options: { permissions: { preset } } });
  expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
}

/** Each registered hook with its `onFailure`, by the name of its script. */
function failures(dir: string): Map<string, string | undefined> {
  const { hooks = {} } = JSON.parse(read(dir, SETTINGS)) as Settings;
  const handlers = Object.values(hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));
  return new Map(handlers.map((handler) => [handler.args[0]?.split('/').at(-1) ?? '', handler.onFailure]));
}

function blocking(dir: string): string[] {
  return [...failures(dir)].flatMap(([script, onFailure]) => (onFailure === 'block' ? [script] : []));
}

function load(change: object): unknown {
  const file = 'modules/permissions/module.json';
  return loadModule('permissions', memoryReader({ [file]: JSON.stringify({ ...manifest, ...change }) }));
}

describe('the guards of a strict project refuse when they cannot run (ADR-0023, 4.0)', () => {
  it('registers exactly the two guards with onFailure: block, and no other hook of the full preset', async () => {
    const dir = await initialised('--permissions', 'strict');
    expect(blocking(dir).sort()).toEqual(GUARDS);
    const others = [...failures(dir)].filter(([script]) => !GUARDS.includes(script));
    expect(others.length).toBeGreaterThan(3);
    expect(others.filter(([, onFailure]) => onFailure !== undefined)).toEqual([]);
  });

  it('differs in its hooks from a normal project by that one key', async () => {
    const strict = JSON.parse(read(await initialised('--permissions', 'strict'), SETTINGS)) as Settings;
    const normal = read(await initialised(), SETTINGS);
    expect(normal).not.toContain('onFailure');
    const without = JSON.parse(
      JSON.stringify(strict.hooks, (key, value: unknown) => (key === 'onFailure' ? undefined : value)),
    ) as unknown;
    expect(without).toEqual((JSON.parse(normal) as Settings).hooks);
  });

  it('gains the key on a switch to strict, and loses it on the way back', async () => {
    const dir = await initialised();
    const before = read(dir, SETTINGS);
    await updated(dir, 'strict');
    expect(blocking(dir).sort()).toEqual(GUARDS);
    await updated(dir, 'normal');
    expect(read(dir, SETTINGS)).toBe(before);
  });

  it('leaves no guard entry behind on uninstall', async () => {
    const dir = await initialised('--permissions', 'strict');
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(() => read(dir, SETTINGS)).toThrow();
  });

  it('leaves a guard entry the person changed as it is, and warns that it is not the kit’s', async () => {
    const dir = await initialised();
    edit(dir, SETTINGS, (text) => text.replace(/(guard-bash\.mjs"\s*\],\s*"timeout": )10/, '$125'));
    configure(dir, { options: { permissions: { preset: 'strict' } } });
    const result = await runUpdate(dir, ['--yes']);
    expect(read(dir, SETTINGS)).toContain('"timeout": 25');
    expect(blocking(dir)).toEqual(['guard-secrets.mjs']);
    expect(result.stderr).toContain('registers the safety guard guard-bash otherwise than the kit writes it');
  });

  it('writes nothing for a guard that optOut leaves out', async () => {
    const dir = await initialised();
    configure(dir, { options: { permissions: { preset: 'strict' }, safety: { optOut: ['guard-secrets'] } } });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(blocking(dir)).toEqual(['guard-bash.mjs']);
  });
});

describe('what a manifest may let fail closed', () => {
  const when = { options: { preset: 'strict' } };
  const guard = 'dist/hooks/guard-bash.mjs';
  const hook = (event: string, onFailure: string): object => ({
    hooks: [{ event, script: guard, timeout: 10, onFailure }],
  });

  it.each([
    ['the stop check', { failClosed: { hooks: ['dist/hooks/stop-check.mjs'], when } }],
    ['format-on-edit', { failClosed: { hooks: ['dist/hooks/format-on-edit.mjs'], when } }],
    ['no hook', { failClosed: { hooks: [], when } }],
    ['a guard in every preset', { failClosed: { hooks: [guard] } }],
    ['a condition on an unknown option', { failClosed: { hooks: [guard], when: { options: { x: true } } } }],
    ['a condition without an option', { failClosed: { hooks: [guard], when: { options: {} } } }],
    ['a misspelled value', { failClosed: { hooks: [guard], when: { options: { preset: 'strickt' } } } }],
    ['the key on a Stop hook', hook('Stop', 'block')],
    ['the key on a PostToolUse hook', hook('PostToolUse', 'block')],
    ['the key with the value continue', hook('PreToolUse', 'continue')],
  ])('refuses %s', (_name, change) => {
    expect(() => load({})).not.toThrow();
    expect(() => load(change)).toThrow(ManifestError);
  });

  it('is asked for by the permissions module alone, never by the safety module', () => {
    const asking = [...KIT.modules].filter(([, kit]) => kit.manifest.failClosed !== undefined);
    expect(asking.map(([id]) => id)).toEqual(['permissions']);
  });
});

describe('doctor on a strict project', () => {
  const programs = (claude: string): { version: () => string; selfTest: () => number } => ({
    version: () => claude,
    selfTest: () => 0,
  });
  const rows = (version: string, strict: boolean): string[] =>
    claudeFindings(version, strict).map(({ severity, problem }) => `${severity} ${problem}`);

  it('warns about a Claude Code older than 2.1.295, only while strict is on', () => {
    const needs = 'but the strict permission preset needs 2.1.295 or later.';
    expect(rows('2.1.294', true)).toEqual([`warn this is Claude Code 2.1.294, ${needs}`]);
    expect(rows('2.1.294', false)).toEqual([]);
    expect(rows('2.1.295', true)).toEqual([]);
    expect(rows('2.1.276', false)[0]).toMatch(/^error .* the kit needs 2\.1\.277 or later\.$/);
    expect(rows('2.1.276', true)).toEqual([
      'error this is Claude Code 2.1.276, but the kit needs 2.1.277 or later, and the strict permission preset needs 2.1.295 or later.',
    ]);
    expect(claudeFindings({ without: 'none' }, true)[0]?.why).toContain('2.1.295');
  });

  it('reads the preset from the project, and finds the guards as the kit wrote them', async () => {
    const strict = await initialised('--permissions', 'strict');
    const old = await runDoctor(strict, [], { programs: programs('2.1.294') });
    expect(old.stdout).toContain('the strict permission preset needs 2.1.295 or later.');
    const current = await runDoctor(strict, [], { programs: programs('99.0.0') });
    expect(current.stdout).not.toContain('strict permission preset');
    expect(current.stdout).not.toContain('INS-10');
    const normal = await runDoctor(await initialised(), [], { programs: programs('2.1.294') });
    expect(normal.stdout).not.toContain('strict permission preset');
  });
});
