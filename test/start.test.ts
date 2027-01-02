import { mkdirSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NEWEST_LINE } from '../src/core/command-words.js';
import { calmPrograms, treeOf } from './doctor-install-helpers.js';
import { fixtureCopy, realTemp, runCliProcess, tempDir, withEnv, writeFiles } from './helpers.js';
import { existingClaudeSetup, runInit, runStart } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { ESCAPE } from './look-helpers.js';

const ASKS = 'What would you like to do?';
const PERSON = { interactive: true } as const;

/** The labels a menu offers, in order. */
function labels(question = ''): string[] {
  return question
    .slice(question.indexOf(': ') + 2)
    .split(' | ')
    .map((choice) => choice.replace(/ \(.*\)$/, ''));
}

async function setUp(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('the start screen in a new project', () => {
  it('says what it found and offers to set it up, and writes nothing when nobody answers', async () => {
    const { dir } = fixtureCopy('ts-app');
    const before = treeOf(dir);
    const ran = await runStart(dir, [], { ...PERSON, answers: [undefined], git: 'dirty' });

    expect(ran.code).toBe(1);
    expect(ran.stdout).toMatch(/Found {2}TypeScript - npm/);
    expect(ran.stdout).toContain('changes that are not committed yet');
    expect(ran.stdout).toContain('Stopped. Nothing was written.');
    expect(ran.asked).toHaveLength(1);
    expect(ran.asked[0]).toContain(ASKS);
    expect(labels(ran.asked[0])).toEqual([
      'Set up this project',
      'Look first, change nothing',
      'Scan a project you downloaded',
    ]);
    expect(ran.defaults).toEqual(['setup']);
    expect(treeOf(dir)).toEqual(before);
  });

  it('sets the project up', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runStart(dir, [], { ...PERSON, answers: ['setup', 'small', true] });

    expect(ran.code).toBe(0);
    expect((await runStart(dir, [], { ...PERSON, answers: [undefined] })).stdout).toContain(' is set up');
  });

  it('looks first and changes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    const before = treeOf(dir);
    const ran = await runStart(dir, [], { ...PERSON, answers: ['look'] });

    expect(ran.code).toBe(0);
    expect(treeOf(dir)).toEqual(before);
  });
});

describe('the start screen in a project that is set up', () => {
  it('offers the check first while the versions are the same', async () => {
    const ran = await runStart(await setUp(), [], { ...PERSON, answers: [undefined] });

    expect(ran.stdout).toMatch(/Version {2}1\.0\.0$/m);
    expect(ran.stdout).toMatch(/Size {5}medium/);
    expect(ran.stdout).toMatch(/Parts {4}\d+ on, \d+ off/);
    expect(ran.stdout).not.toContain('Open');
    expect(labels(ran.asked[0])).toEqual(['Check', 'Update', 'Turn parts on or off', 'Remove']);
    expect(ran.defaults).toEqual(['check']);
  });

  it('offers the update first once this version is newer', async () => {
    const dir = await setUp();
    const ran = await runStart(dir, [], { ...PERSON, version: '1.1.0', answers: [undefined] });

    expect(ran.stdout).toContain('set up with 1.0.0, this is 1.1.0');
    expect(labels(ran.asked[0])).toEqual(['Update to 1.1.0', 'Check', 'Turn parts on or off', 'Remove']);
    expect(ran.defaults).toEqual(['update']);
  });

  it('says nothing of its parts while the record of them is gone', async () => {
    const dir = await setUp();
    rmSync(path.join(dir, TEST_BRAND.stateDir, 'lock.json'));
    const ran = await runStart(dir, [], { ...PERSON, answers: [undefined] });

    expect(ran.stdout).toMatch(/Size {2}medium/);
    expect(ran.stdout).not.toContain('Parts');
    expect(labels(ran.asked[0])).toEqual(['Update to 1.0.0', 'Check', 'Remove']);
  });

  it('asks nothing when a newer version set it up, and names the line that helps', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes'], { version: '2.0.0' });
    const ran = await runStart(dir, [], PERSON);

    expect(ran.code).toBe(1);
    expect(ran.stdout).toContain(`This project was set up with the newer 2.0.0. Run:\n   ${NEWEST_LINE}\n`);
    expect(ran.asked).toEqual([]);
  });

  it('counts the files that wait for a decision', async () => {
    const dir = existingClaudeSetup();
    expect((await runInit(dir, ['--yes'])).code).toBe(2);

    expect((await runStart(dir, [], { ...PERSON, answers: [undefined] })).stdout).toContain(
      '1 file waits for your decision',
    );
  });

  it('turns a part off that is on, after the plan and a yes', async () => {
    const dir = await setUp();
    const ran = await runStart(dir, [], { ...PERSON, answers: ['parts', 'knowledge', 'yes'] });

    expect(ran.code).toBe(0);
    expect(ran.asked[1]).toContain('Which part?');
    expect(ran.asked[1]).toContain('knowledge (on)');
    expect(labels(ran.asked[1])).not.toContain('base');
    expect(labels(ran.asked[1])).not.toContain('turn');
    const after = await runStart(dir, [], { ...PERSON, answers: ['parts', undefined] });
    expect(after.asked[1]).toContain('knowledge (off)');
    expect(after.code).toBe(1);
  });

  it.each([
    ['check', (dir: string) => `${TEST_BRAND.displayName} check  ${path.basename(dir)}`],
    ['update', () => `${TEST_BRAND.displayName} update  1.0.0`],
    ['remove', (dir: string) => `${TEST_BRAND.displayName} remove  ${path.basename(dir)}`],
  ])('runs the command behind %s in the same folder', async (answer, shown) => {
    const dir = await setUp();
    const ran = await runStart(dir, [], {
      ...PERSON,
      answers: [answer, undefined],
      programs: calmPrograms(),
      git: 'clean',
    });

    expect(ran.stdout).toContain(shown(dir));
  });
});

const scanned = (name: string): string => `${TEST_BRAND.displayName} scan  ${name}\n`;

describe('scanning from the start screen', () => {
  it('asks for the folder until there is one, and looks into that one', async () => {
    const home = realTemp();
    const dir = path.join(home, 'work');
    mkdirSync(dir);
    writeFiles(home, { 'Downloads/app/README.md': 'Hello.\n' });
    const ran = await runStart(dir, [], {
      ...PERSON,
      home,
      answers: ['scan', '', 'no-such-folder', '~/Downloads/app'],
    });

    expect(ran.stdout.split('There is no folder with this name. Try again.')).toHaveLength(3);
    expect(ran.stdout).toContain(scanned('app'));
    expect(ran.code).toBe(0);
  });

  const QUOTED = [
    ['in single quotes', "'~/my app'", 'my app'],
    ['in double quotes', '"~/my app"', 'my app'],
    ['that really has quotes around it', "'my app'", "'my app'"],
  ] as const;
  // On Windows a backslash stands between folders.
  const BACKSLASHED = [
    ['with a backslash before its space', '~/my\\ app ', 'my app'],
    ['that really has a backslash in it', '~/my\\ app', 'my\\ app'],
  ] as const;
  it.each([...QUOTED, ...(process.platform === 'win32' ? [] : BACKSLASHED)])(
    'finds a folder dragged into the window %s',
    async (_, typed, name) => {
      const home = realTemp({ 'my app/README.md': 'Hello.\n', [`${name}/README.md`]: 'Hello.\n' });
      const ran = await runStart(home, [], { ...PERSON, home, answers: ['scan', typed] });

      expect(ran.stdout).not.toContain('There is no folder');
      expect(ran.stdout).toContain(scanned(name));
    },
  );

  it('is all that the home folder offers, with the reason', async () => {
    const home = realpathSync.native(tempDir());
    const ran = await runStart(home, [], { ...PERSON, home, answers: [undefined] });

    expect(ran.stdout).toContain('This is your home folder, above every project of yours.');
    expect(ran.stdout).toMatch(/To set up a project, type npx \S+ in its folder\./);
    expect(labels(ran.asked[0])).toEqual(['Scan a project you downloaded']);
  });
});

// Windows takes none of these characters in a name.
describe.skipIf(process.platform === 'win32')('a folder with a hostile name', () => {
  it('shows its name as text on one line', async () => {
    const name = `${ESCAPE}[2J\r\n? Overwrite (y|N)\u202e${'x'.repeat(200)}`;
    const dir = path.join(realTemp(), name);
    mkdirSync(dir);
    writeFiles(dir, { 'package.json': '{}' });
    await runInit(dir, ['--yes']);
    const ran = await runStart(dir, [], { ...PERSON, answers: [undefined] });

    expect(ran.stdout).toMatch(/ \\u001b\[2J\S*\.\.\.x+ is set up$/m);
    expect(ran.stdout).not.toMatch(/[^\P{C}\n]/u);
    expect(ran.stdout).not.toMatch(/^\s*\? Overwrite/m);
  });
});

describe('a folder that is not there', () => {
  it('is an error, as with every command', async () => {
    const ran = await runStart(path.join(tempDir(), 'gone'), [], PERSON);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('is not a folder');
  });
});

describe('the scripts view', () => {
  it.each([
    ['a pipe', [], {}],
    ['CI', [], { ...PERSON, interactive: false, env: { CI: '1' } }],
    ['--json', ['--json'], PERSON],
    ['CI on a terminal', [], { ...PERSON, env: { CI: 'true' } }],
  ] as const)('prints the whole help in %s, and asks nothing', async (_, args, setup) => {
    const { dir } = fixtureCopy('ts-app');
    const whole = await runStart(dir, ['help', 'all']);
    const ran = await runStart(dir, args, setup);

    expect(ran).toEqual({ ...whole, code: 0, asked: [], defaults: [] });
    expect(ran.stdout).toContain('Usage: ');
    expect(ran.stdout).not.toMatch(new RegExp(`[${ESCAPE}\\r]`));
  });

  it('is the same for the program itself', () => {
    const plain = withEnv({ NO_COLOR: '1' });
    delete plain.FORCE_COLOR;
    const ran = runCliProcess([], { env: plain });

    expect(ran).toEqual(runCliProcess(['--help'], { env: plain }));
    expect(ran.status).toBe(0);
  });
});

describe('the help on a terminal', () => {
  const SHORT = 'It shows you the rest.';

  it.each([[['--help']], [['-h']], [['help']]])('is one screen for %j', async (args) => {
    const ran = await runStart(tempDir(), args, PERSON);

    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain(SHORT);
    expect(ran.stdout).not.toContain('Usage: ');
  });

  it('stands in for the start screen with --yes, which asks nothing', async () => {
    const ran = await runStart(tempDir(), ['--yes'], PERSON);

    expect(ran).toMatchObject({ code: 0, asked: [] });
    expect(ran.stdout).toContain(SHORT);
  });

  it('is the whole help in a dumb terminal, as in a script', async () => {
    const ran = await runStart(tempDir(), [], { ...PERSON, env: { TERM: 'dumb' } });

    expect(ran).toMatchObject({ code: 0, asked: [] });
    expect(ran.stdout).toBe((await runStart(tempDir())).stdout);
  });

  it('says everything with help all, and more about one command with its name', async () => {
    expect((await runStart(tempDir(), ['help', 'all'], PERSON)).stdout).toContain('Exit codes: ');
    expect((await runStart(tempDir(), ['help', 'update'], PERSON)).stdout).toContain(' update [options]');
  });
});

describe('the time to the first line', () => {
  it('is under 300 ms once the program is warm', async () => {
    const dir = await setUp();
    const times: number[] = [];
    for (let run = 0; run < 6; run += 1) {
      const started = performance.now();
      await runStart(dir, [], {
        ...PERSON,
        git: 'real',
        answers: [undefined],
        whileAsking: () => times.push(performance.now() - started),
      });
    }

    expect(Math.min(...times.slice(1))).toBeLessThan(300);
  });
});
