import { describe, expect, it } from 'vitest';
import { CHECK_COMMANDS, CHECK_RULES, checksFinding, detectedChecks } from '../src/core/check-commands.js';
import { detectStack } from '../src/core/detect.js';
import { ManifestError } from '../src/core/errors.js';
import { loadModule } from '../src/core/loader.js';
import { bashContext, bashDecision } from './hook-helpers.js';
import { KIT } from './init-helpers.js';
import { memoryReader } from './kit-fixtures.js';

// The permissions module under an id of the test's choice, with these allow rules.
function load(id: string, allow: readonly string[]): unknown {
  const manifest = { ...KIT.modules.get('permissions')?.manifest, failClosed: undefined };
  const text = JSON.stringify({ ...manifest, id, permissions: { allow } });
  return loadModule(id, memoryReader({ [`modules/${id}/module.json`]: text }));
}

function detected(files: Readonly<Record<string, string>>): string[] {
  const names = Object.keys(files);
  const view = {
    list: (folder: string) => (folder === '' ? names : []),
    read: (file: string) => files[file],
  };
  const profile = detectStack(view);
  return detectedChecks(profile, profile.stack);
}

const scriptsNamed = (...names: string[]): Record<string, string> => ({
  'package.json': JSON.stringify({ scripts: Object.fromEntries(names.map((name) => [name, 'true'])) }),
});

describe('the rules relaxed may write (ADR-0023, limits 1 to 6)', () => {
  it('are this exact list', () => {
    const scripts = ['build', 'test', 'lint', 'typecheck', 'type-check', 'types'];
    const byManager = ['npm', 'pnpm', 'yarn'].flatMap((manager) =>
      scripts.map((script) => `${manager} run ${script}`),
    );
    expect(CHECK_COMMANDS).toEqual([...byManager, 'pytest', 'ruff check .', 'mypy .', 'pyright']);
    expect(CHECK_RULES).toEqual(CHECK_COMMANDS.map((command) => `Bash(${command})`));
  });

  it.each(CHECK_COMMANDS)('%s is plain text, starts no runner and passes guard-bash', (command) => {
    expect(command).toMatch(/^[a-z][a-z0-9 .:_-]*$/);
    const [program = '', run, script] = command.split(' ');
    const runners =
      'bash sh zsh fish dash pwsh powershell cmd env xargs sudo doas node python python3 deno bun ruby perl php npx uvx pipx uv poetry make';
    expect(runners.split(' ')).not.toContain(program);
    if (run === 'run') expect(script).toMatch(/^[a-z0-9][a-z0-9:_-]*$/);
    expect(bashDecision(command)).toBe('allow');
    expect(bashDecision(command, bashContext({ checkCommands: [command] }))).toBe('allow');
  });

  it.each(CHECK_COMMANDS)('%s asks outside its folders and behind xargs or a variable', (command) => {
    const context = bashContext({ checkCommands: [command] });
    for (const line of [
      `cd node_modules/x && ${command}`,
      `echo a | xargs ${command}`,
      `NODE_OPTIONS=--require=./x.js ${command}`,
    ]) {
      expect(bashDecision(line, context), line).toBe('ask');
    }
  });

  it.each([
    'npx vitest',
    'node test.js',
    'bash test.sh',
    'make test',
    'npm run x *',
    'npm run a;b',
    'npm run $(x)',
    'npm run -rf',
    `npm run ${'x'.repeat(200)}`,
    'npm run test:*',
    'npm run test\n',
    ' npm run test',
    'npm run  test',
    'NPM run test',
    'npm run format',
    'npm run deploy',
    'bun run test',
    'deno task test',
    'uv run pytest',
    'poetry run pytest',
    'pytest -p x',
    '*',
    '',
  ])('%j is refused in the config and in the manifest', (command) => {
    expect(checksFinding([command])).toMatchObject({ location: '[0]' });
    expect(() => load('permissions', [`Bash(${command})`])).toThrow(ManifestError);
  });

  it('are at most eight, each once', () => {
    expect(checksFinding(CHECK_COMMANDS.slice(0, 8))).toBeUndefined();
    expect(checksFinding(CHECK_COMMANDS.slice(0, 9))).toMatchObject({
      location: '[8]',
      problem: 'is one more than the 8 allowed',
    });
    expect(checksFinding(['pytest', 'pytest'])).toMatchObject({
      location: '[1]',
      problem: 'repeats "pytest"',
    });
    expect(() => load('permissions', CHECK_RULES.slice(0, 8))).not.toThrow();
    expect(() => load('permissions', CHECK_RULES.slice(0, 9))).toThrow(ManifestError);
  });

  it('are in no manifest the kit ships, and refused in any other module', () => {
    for (const [id, { manifest }] of KIT.modules) expect(manifest.permissions.allow, id).toBeUndefined();
    expect(() => load('safety', ['Bash(npm run test)'])).toThrow(/only the permissions module may allow/);
  });
});

describe('the commands detection hands to relaxed', () => {
  it('takes no script with a name of its own', () => {
    expect(detected(scriptsNamed('x *', 'a;b', '$(x)', '-rf', 'x'.repeat(200), 'deploy', 'format'))).toEqual(
      [],
    );
    expect(detected(scriptsNamed('test', 'test *'))).toEqual(['npm run test']);
  });

  it('takes no command behind a runner, and no script that only watches', () => {
    expect(detected({ ...scriptsNamed('test'), 'bun.lock': '' })).toEqual([]);
    expect(detected({ 'requirements.txt': 'pytest\nruff\n' })).toEqual(['pytest', 'ruff check .']);
    expect(detected({ 'requirements.txt': 'pytest\n', 'uv.lock': '' })).toEqual([]);
    expect(detected({ 'package.json': '{"scripts":{"test":"jest --watch","lint":"eslint ."}}' })).toEqual([
      'npm run lint',
    ]);
  });
});
