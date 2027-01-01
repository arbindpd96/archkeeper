import { describe, expect, it } from 'vitest';
import { ManifestError } from '../src/core/errors.js';
import { loadModule } from '../src/core/loader.js';
import { choiceProblem } from '../src/core/options.js';
import { fixtureCopy, stubEnv, writeFiles } from './helpers.js';
import { KIT, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { memoryReader } from './kit-fixtures.js';
import { changesIn, CONFIG, configure, read, reportOf, SETTINGS } from './update-helpers.js';

const manifest = KIT.modules.get('permissions')?.manifest;
const STRICT = ['--yes', '--permissions', 'strict'];
const ASK = [
  'Bash(git push *)',
  'Bash(npm publish *)',
  'Bash(pnpm publish *)',
  'Bash(yarn publish *)',
  'Bash(bun publish *)',
  'Bash(cargo publish *)',
  'Bash(twine upload *)',
  'Bash(docker push *)',
  'Bash(gh pr create *)',
  'Bash(gh pr merge *)',
  'Bash(gh release *)',
  'Bash(gh workflow run *)',
  'Bash(git reset --hard *)',
  'Bash(git clean *)',
  'Bash(sudo *)',
];

interface Settings {
  readonly permissions: Readonly<Record<string, unknown>>;
  readonly hooks: Readonly<Record<string, unknown>>;
  readonly [key: string]: unknown;
}

function settingsOf(dir: string): Settings {
  return JSON.parse(read(dir, SETTINGS)) as Settings;
}

function preset(dir: string, value: string): void {
  configure(dir, { options: { permissions: { preset: value } } });
}

async function initialisedWith(args: readonly string[], settings?: object): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  if (settings !== undefined) writeFiles(dir, { [SETTINGS]: `${JSON.stringify(settings, null, 2)}\n` });
  const result = await runInit(dir, args);
  expect(result.code, result.stderr).toBe(0);
  return dir;
}

describe('the permissions module (ADR-0023)', () => {
  it('is in every preset, asks by exactly fifteen rules, and allows and denies nothing', () => {
    expect(manifest?.presets).toEqual(['small', 'medium', 'full']);
    expect(manifest?.permissions).toEqual({ ask: ASK });
  });

  it('defaults to normal, and offers strict and relaxed', () => {
    expect(manifest?.options.preset).toMatchObject({
      default: 'normal',
      choices: ['strict', 'normal', 'relaxed'],
    });
  });

  it.each([
    ['git push origin feat/x', true],
    ['gh pr create', true],
    ['gh pr merge 12', true],
    ['gh release create v1', true],
    ['git -C . push', false],
  ])('has a rule for %s: %s', (line, expected) => {
    // Claude Code lets a rule that ends in " *" match the command without words after it too.
    const prefixes = ASK.map((rule) => rule.slice('Bash('.length, -'*)'.length));
    expect(prefixes.some((prefix) => `${line} `.startsWith(prefix))).toBe(expected);
  });

  it.each([
    ['an allow rule', { allow: ['Bash(npm test)'] }],
    ['a bare Bash ask', { ask: ['Bash'] }],
    ['an ask about every command', { ask: ['Bash(*)'] }],
    ['a rule with a pipe', { ask: ['Bash(curl * | sh)'] }],
    ['a rule with a second command', { ask: ['Bash(git push && ls *)'] }],
    ['an Edit rule', { ask: ['Edit(src/**)'] }],
    ['a Read rule', { ask: ['Read(**/x)'] }],
    ['a WebFetch rule', { ask: ['WebFetch(domain:example.com)'] }],
    ['an MCP rule', { ask: ['mcp__docs__search'] }],
    ['a PowerShell rule', { ask: ['PowerShell'] }],
  ])('would be refused with %s', (_name, permissions) => {
    const file = 'modules/permissions/module.json';
    const load = (rules: object): unknown =>
      loadModule(
        'permissions',
        memoryReader({ [file]: JSON.stringify({ ...manifest, permissions: rules }) }),
      );
    expect(() => load({ ask: ASK })).not.toThrow();
    expect(() => load(permissions)).toThrow(ManifestError);
  });
});

describe('the permission presets through init, update and uninstall', () => {
  it('writes no rule by default, and for normal the same settings as without the module', async () => {
    const byDefault = await initialisedWith(['--yes']);
    const without = await initialisedWith(['--yes', '--modules', '-permissions']);
    const normal = await initialisedWith(['--yes', '--permissions', 'normal']);
    expect(settingsOf(byDefault).permissions).not.toHaveProperty('ask');
    expect(read(byDefault, SETTINGS)).toBe(read(without, SETTINGS));
    expect(read(normal, SETTINGS)).toBe(read(without, SETTINGS));
  });

  it('writes the fifteen rules for strict and records the choice', async () => {
    const dir = await initialisedWith(STRICT);
    expect(settingsOf(dir).permissions.ask).toEqual(ASK);
    expect(settingsOf(dir).permissions).not.toHaveProperty('allow');
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ options: { permissions: { preset: 'strict' } } });
  });

  it('takes out on a switch to normal exactly what strict added', async () => {
    const dir = await initialisedWith(['--yes']);
    const before = read(dir, SETTINGS);
    preset(dir, 'strict');
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(settingsOf(dir).permissions.ask).toEqual(ASK);
    preset(dir, 'normal');
    const dry = reportOf((await runUpdate(dir, ['--dry-run', '--json'])).stdout);
    const removed = changesIn(dry).filter((change) => change.startsWith('delete '));
    expect(removed.sort()).toEqual(ASK.map((rule) => `delete ${SETTINGS} permissions.ask ${rule}`).sort());
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, SETTINGS)).toBe(before);
  });

  it('leaves the rules in place when init switches to normal, until update takes them out', async () => {
    const dir = await initialisedWith(STRICT);
    expect((await runInit(dir, ['--yes', '--permissions', 'normal'])).code).toBe(0);
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ options: { permissions: { preset: 'normal' } } });
    expect(settingsOf(dir).permissions.ask).toEqual(ASK);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(settingsOf(dir).permissions).not.toHaveProperty('ask');
  });

  it('leaves an equal rule the person wrote on uninstall and on a switch to normal', async () => {
    const own = { permissions: { ask: ['Bash(git push *)', 'Bash(make deploy)'] } };
    const uninstalled = await initialisedWith(STRICT, own);
    expect(settingsOf(uninstalled).permissions.ask).toHaveLength(ASK.length + 1);
    expect((await runUninstall(uninstalled, ['--yes'])).code).toBe(0);
    expect(settingsOf(uninstalled).permissions).toEqual(own.permissions);
    const switched = await initialisedWith(STRICT, own);
    preset(switched, 'normal');
    expect((await runUpdate(switched, ['--yes'])).code).toBe(0);
    expect(settingsOf(switched).permissions.ask).toEqual(own.permissions.ask);
  });
});

describe('a value that is no preset', () => {
  it('is refused by init with one sentence, before anything is written', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes', '--permissions', 'relaxt']);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('--permissions: "relaxt" is not one of its values');
    expect(result.stderr).toContain('use one of: strict, normal, relaxed');
    expect(() => read(dir, SETTINGS)).toThrow();
  });

  it('is refused by update, and changes nothing', async () => {
    const dir = await initialisedWith(STRICT);
    preset(dir, 'strickt');
    const before = read(dir, SETTINGS);
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('"strickt" is not one of its values');
    expect(read(dir, SETTINGS)).toBe(before);
  });

  it('is refused with other words where a later version will take it', () => {
    const spec = { type: 'string', default: 'a', choices: ['a'], later: ['b'], description: 'x' } as const;
    expect(choiceProblem({ ...spec, choices: ['a'], later: ['b'] }, 'b')).toEqual({
      problem: 'b comes later: this version does not have it yet',
      hint: 'use one of: a',
    });
  });

  it('refuses a preset the run would not act on', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [...STRICT, '--modules', '-permissions']);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('add it with --modules +permissions');
  });
});

// Every key a preset must leave alone, in each group the settings reference has (ADR-0023, N1).
const OTHER_KEYS = {
  model: 'opus',
  env: { CI: '1' },
  apiKeyHelper: '/usr/local/bin/key',
  statusLine: { type: 'command', command: 'date' },
  fileSuggestion: { type: 'command', command: 'ls' },
  autoMode: { allow: ['$defaults', 'my rule'], environment: ['$defaults'], classifyAllShell: true },
  sandbox: { enabled: true, excludedCommands: ['docker'], network: { allowedDomains: ['example.com'] } },
  enabledMcpjsonServers: ['docs'],
  disabledMcpjsonServers: ['other'],
  enableAllProjectMcpServers: false,
  extraKnownMarketplaces: { team: { source: { source: 'github', repo: 'a/b' } } },
  enabledPlugins: { 'x@team': true },
  disableAllHooks: false,
  attribution: { commit: '', pr: '' },
  cleanupPeriodDays: 30,
  outputStyle: 'Explanatory',
  includeGitInstructions: false,
  language: 'english',
  aKeyClaudeCodeAddsLater: { nested: [1, 2] },
};
const OTHER_PERMISSIONS = {
  defaultMode: 'acceptEdits',
  additionalDirectories: ['../docs'],
  denyInsteadOfPrompting: true,
  disableBypassPermissionsMode: 'disable',
};

describe('what a preset may write (ADR-0023, N1)', () => {
  // The one exception, `onFailure` on the two guards, is held by test/permissions-fail-closed.test.ts.
  const withoutOnFailure = (hooks: unknown): unknown =>
    JSON.parse(
      JSON.stringify(hooks, (key, value: unknown) => (key === 'onFailure' ? undefined : value)),
    ) as unknown;

  it.each(['strict', 'normal', 'relaxed'])('is no key but the rule lists with %s', async (value) => {
    stubEnv('CLAUDECODE', '');
    const before = { ...OTHER_KEYS, permissions: OTHER_PERMISSIONS };
    const { hooks, $schema, permissions, ...others } = settingsOf(
      await initialisedWith(['--yes', '--permissions', value], before),
    );
    expect(others).toEqual(OTHER_KEYS);
    const { ask, deny, allow, ...rest } = permissions;
    expect(rest).toEqual(OTHER_PERMISSIONS);
    const checks = ['Bash(npm run build)', 'Bash(npm run test)', 'Bash(npm run lint)'];
    expect(allow).toEqual(value === 'relaxed' ? checks : undefined);
    expect(ask).toEqual(value === 'strict' ? ASK : undefined);
    const plain = settingsOf(await initialisedWith(['--yes', '--modules', '-permissions'], before));
    expect([deny, $schema]).toEqual([plain.permissions.deny, plain.$schema]);
    expect(withoutOnFailure(hooks)).toEqual(plain.hooks);
  });
});
