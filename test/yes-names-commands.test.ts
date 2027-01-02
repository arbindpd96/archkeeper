import { describe, expect, it } from 'vitest';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitSetup, runInit, runModules, runUpdate } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const SCREEN = { interactive: true, columns: 100 };
const LATER = { version: '1.1.0' };
const HIDDEN = '\u3164';

/** ts-app whose config, as a stranger may send it, has format-on-edit run a command. */
function sent(command: readonly string[], remove: readonly string[] = []): string {
  const { dir } = fixtureCopy('ts-app');
  configure(dir, command, remove);
  return dir;
}

function configure(dir: string, command: readonly string[], remove: readonly string[] = []): void {
  const options = { 'format-on-edit': { commands: [command] } };
  const config = { preset: 'medium', modules: { add: [], remove }, options, compose: {} };
  writeFiles(dir, {
    'package.json': JSON.stringify({ name: 'sent', devDependencies: { prettier: '^3.0.0' } }),
    [CONFIG]: JSON.stringify(config),
  });
}

/** An installed project whose config gets a command afterwards, as a pull brings one. */
async function pulled(command: readonly string[]): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, {
    'package.json': JSON.stringify({ name: 'mine', devDependencies: { prettier: '^3.0.0' } }),
  });
  expect((await runInit(dir, ['--preset', 'medium', '--yes'])).code).toBe(0);
  configure(dir, command);
  return dir;
}

const WAYS: readonly (readonly [way: string, flags: readonly string[], setup: InitSetup])[] = [
  ['in a pipe', ['--yes'], {}],
  ['on a screen', ['--yes'], SCREEN],
  ['as JSON', ['--yes', '--json'], {}],
];

describe('a run with --yes names the commands that hooks will run after an edit', () => {
  it.each(WAYS)('setup %s', async (_, flags, setup) => {
    const { code, stderr } = await runInit(sent(['node', 'x.js']), flags, setup);
    expect(code).toBe(0);
    expect(stderr).toContain(`commands in ${CONFIG} run "node x.js" after each edit Claude makes`);
  });

  it.each(WAYS)('update %s', async (_, flags, setup) => {
    const { code, stderr } = await runUpdate(await pulled(['node', 'x.js']), flags, { ...LATER, ...setup });
    expect(code).toBe(0);
    expect(stderr).toContain(`commands in ${CONFIG} run "node x.js" after each edit Claude makes`);
  });

  it('a part that is turned on', async () => {
    const dir = sent(['node', 'x.js'], ['format-on-edit']);
    expect((await runInit(dir, ['--yes'])).stderr).not.toContain('node x.js');
    const { code, stderr } = await runModules(dir, ['on', 'format-on-edit', '--yes']);
    expect(code).toBe(0);
    expect(stderr).toContain('run "node x.js" after each edit Claude makes');
  });

  it('and lets nothing in a command hide or push away its rest', async () => {
    const command = ['node', 'x.js', HIDDEN.repeat(300), ' '.repeat(500), '\u202e\u001b[2J', 'payload.js'];
    const { stderr } = await runInit(sent(command), ['--yes']);
    const [line = ''] = stderr.split('\n').filter((one) => one.includes('after each edit'));
    expect(line).toContain('payload.js');
    expect(line).toContain('blanks]');
    expect(line).not.toMatch(/ {41}|\u3164|[^\P{C}\n]/u);
  });
});

it('a dry run names them too, and writes nothing', async () => {
  const dir = sent(['node', 'x.js']);
  const before = projectText(dir);
  const { stderr } = await runInit(dir, ['--dry-run']);
  expect(stderr).toContain('run "node x.js" after each edit Claude makes');
  expect(projectText(dir)).toBe(before);
});
