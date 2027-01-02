import { rmSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { stubEnv } from './helpers.js';
import { type InitRan, runDoctor, runInit, runModules, runUninstall, runUpdate } from './init-helpers.js';
import {
  allowed,
  CHECKS,
  choose,
  inOneLine,
  initialised,
  project,
  recorded,
  RELAXED,
  RULES,
  settingsWith,
} from './relaxed-helpers.js';
import { CONFIG, configure, edit, read, SETTINGS } from './update-helpers.js';

const UNCONFIRMED = 'nobody has said yes to that here';

function nothingWritten(dir: string): void {
  expect(() => read(dir, SETTINGS)).toThrow();
  expect(() => read(dir, CONFIG)).toThrow();
}

beforeEach(() => {
  // A coding agent that runs these tests has its mark set, and no rule is written there.
  stubEnv('CLAUDECODE', '');
});

describe('init --permissions relaxed (ADR-0023)', () => {
  it('writes one exact rule for each command it records in the config', async () => {
    const dir = await initialised(RELAXED);
    expect(recorded(dir)).toEqual(CHECKS);
    expect(allowed(dir)).toEqual(RULES);
    const plain = JSON.parse(read(await initialised(['--yes']), SETTINGS)) as { permissions: object };
    const withRules = { ...plain, permissions: { ...plain.permissions, allow: RULES } };
    expect(JSON.parse(read(dir, SETTINGS))).toEqual(withRules);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    const again = await runInit(dir, ['--yes']);
    expect(again.code).toBe(0);
    expect(again.stderr).not.toContain('without asking (');
  });

  it('shows each script with its body and the three sentences before it asks, and defaults to no', async () => {
    const dir = project({ pretest: 'node prepare.js', test: 'vitest run', build: 'tsc && ./deploy.sh' });
    const setup = { interactive: true, answers: [true, true] };
    const result = await runInit(dir, ['--preset', 'small', '--permissions', 'relaxed'], setup);
    expect(result.code, result.stderr).toBe(0);
    const shown = inOneLine(result.stderr);
    expect(shown).toContain('"npm run build" without asking (package.json build: "tsc && ./deploy.sh")');
    expect(shown).toContain('(package.json pretest: "node prepare.js", test: "vitest run")');
    expect(shown).toContain('in the project folder, also after someone changes what a script does');
    expect(shown).toContain('you commit, so they hold for every teammate who trusts this folder');
    expect(shown).toContain('for a teammate without it, the rules hold in every folder');
    expect(shown).toContain('in auto mode, the classifier no longer sees these commands');
    expect(shown).toContain('{"autoMode":{"classifyAllShell":true}}');
    const at = result.asked.indexOf('Let Claude run these 2 commands without asking?');
    expect(result.defaults[at]).toBe(false);
    expect(read(dir, SETTINGS)).not.toContain('autoMode');
  });

  it('names the package folders the config lets the commands run in too', async () => {
    const dir = await initialised(['--yes']);
    choose(dir, 'normal', { checkFolders: ['packages/api', 'packages/web'] });
    const { stderr } = await runInit(dir, RELAXED);
    expect(inOneLine(stderr)).toContain(
      'this holds in the project folder and in "packages/api", "packages/web", also after someone changes',
    );
  });

  it.each([false, undefined])('writes nothing at all when the answer is %s', async (answer) => {
    const dir = project({ test: 'vitest run' });
    const setup = { interactive: true, answers: [answer] };
    const result = await runInit(dir, ['--preset', 'small', '--permissions', 'relaxed'], setup);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain('Nothing was written');
    nothingWritten(dir);
  });

  it('writes nothing on --dry-run, and without --yes where no one can answer', async () => {
    const dir = project({ test: 'vitest run' });
    const dry = await runInit(dir, ['--permissions', 'relaxed', '--dry-run']);
    expect(inOneLine(dry.stderr)).toContain('relaxed lets Claude run "npm run test"');
    expect((await runInit(dir, ['--permissions', 'relaxed'])).code).not.toBe(0);
    nothingWritten(dir);
  });

  it('is refused without guard-bash, whose limits it needs', async () => {
    const bare = project({ test: 'vitest run' });
    const optedOut = await initialised(['--yes']);
    choose(optedOut, 'normal', { optOut: ['guard-bash'] });
    const results = [
      await runInit(bare, [...RELAXED, '--modules', '-safety']),
      await runInit(optedOut, RELAXED),
    ];
    for (const result of results) {
      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('relaxed needs guard-bash, which this run leaves out');
    }
  });

  it('adds no rule where it finds no check command, and says so', async () => {
    const dir = project({ deploy: './deploy.sh' });
    const result = await runInit(dir, RELAXED);
    expect(result.code, result.stderr).toBe(0);
    expect(allowed(dir)).toBeUndefined();
    for (const { stderr } of [result, await runUpdate(dir, ['--yes'])]) {
      expect(inOneLine(stderr)).toContain('relaxed changes nothing in this project: ');
      expect(inOneLine(stderr)).toContain('So Claude asks as often as with normal');
      expect(stderr).not.toContain('--permissions relaxed');
    }
  });

  it('names itself as the way out only where it would find a command', async () => {
    const dir = await initialised(['--yes']);
    choose(dir, 'relaxed', {});
    const { stderr } = await runUpdate(dir, ['--yes']);
    expect(inOneLine(stderr)).toContain('relaxed lets no command run without asking here');
    expect(inOneLine(stderr)).toContain('setup --permissions relaxed records');
  });

  it('escapes a script that could disguise the line', async () => {
    const dir = project({ test: 'vitest run\u001b[2K\rharmless' });
    const { stderr } = await runInit(dir, RELAXED);
    expect(stderr).toContain(String.raw`\u001b[2K\rharmless`);
    expect(stderr).not.toContain('\u001b[2K');
  });
});

describe('a config that says relaxed, which nobody here has confirmed', () => {
  const unconfirmed = async (): Promise<string> => {
    const dir = await initialised(['--yes']);
    choose(dir, 'relaxed', { checkCommands: ['npm run test'] });
    return dir;
  };
  const refused = (result: InitRan, dir: string): void => {
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(UNCONFIRMED);
    expect(allowed(dir)).toBeUndefined();
  };

  it('gets no rule from update, init or modules with --yes', async () => {
    const dir = await unconfirmed();
    refused(await runUpdate(dir, ['--yes']), dir);
    refused(await runUpdate(dir, ['--yes', '--json']), dir);
    refused(await runInit(dir, ['--yes']), dir);
    refused(await runModules(dir, ['disable', 'knowledge', '--yes']), dir);
  });

  it('gets its rule from update after a yes on a terminal, and none after a no', async () => {
    const dir = await unconfirmed();
    const no = await runUpdate(dir, [], { interactive: true, answers: [false] });
    expect([no.code, no.defaults]).toEqual([1, [false]]);
    expect(no.asked).toEqual(['Let Claude run this command without asking?']);
    expect(allowed(dir)).toBeUndefined();
    const yes = await runUpdate(dir, [], { interactive: true, answers: [true, 'yes'] });
    expect(yes.code, yes.stderr).toBe(0);
    expect(allowed(dir)).toEqual(['Bash(npm run test)']);
  });

  it('asks again for a command added later, and names only that one', async () => {
    const dir = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: [...CHECKS, 'npm run typecheck'] });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('which would let "npm run typecheck" run without asking');
    expect(inOneLine(result.stderr)).toContain('package.json has no such script now');
    expect(allowed(dir)).toEqual(RULES);
  });

  it('gets a rule the person deleted back only with a yes on a terminal', async () => {
    const dir = await initialised(RELAXED);
    edit(dir, SETTINGS, (text) => text.replace('"Bash(npm run test)",', ''));
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(allowed(dir)).toEqual(['Bash(npm run build)', 'Bash(npm run lint)']);
    const scripted = await runUpdate(dir, ['--yes', '--restore', SETTINGS]);
    expect(scripted.stderr).toContain(UNCONFIRMED);
    expect(allowed(dir)).toHaveLength(2);
    const setup = { interactive: true, answers: [true, 'yes'] };
    const asked = await runUpdate(dir, ['--restore', SETTINGS], setup);
    expect(asked.code, asked.stderr).toBe(0);
    expect(allowed(dir)).toHaveLength(3);
  });

  it.each(['npx vitest', 'npm run x *', 'rm -rf .'])('stops on %s, and changes nothing', async (command) => {
    const dir = await initialised(RELAXED);
    const before = read(dir, SETTINGS);
    choose(dir, 'relaxed', { checkCommands: ['npm run test', command] });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('options.safety.checkCommands[1]');
    expect(read(dir, SETTINGS)).toBe(before);
  });
});

describe('the way back from relaxed', () => {
  it.each(['normal', 'strict'])('takes out exactly its rules on a switch to %s', async (preset) => {
    const dir = await initialised(RELAXED, ['Bash(make docs)']);
    expect(allowed(dir)).toEqual(['Bash(make docs)', ...RULES]);
    choose(dir, preset, { checkCommands: CHECKS });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(allowed(dir)).toEqual(['Bash(make docs)']);
  });

  it('takes them out at once with init, which needs no update after it', async () => {
    const dir = await initialised(RELAXED);
    expect((await runInit(dir, ['--yes', '--permissions', 'normal'])).code).toBe(0);
    expect(allowed(dir)).toBeUndefined();
  });

  it('leaves an equal rule the person wrote, on a switch and after uninstall', async () => {
    const mine = ['Bash(npm run test)'];
    const switched = await initialised(RELAXED, mine);
    expect(allowed(switched)).toEqual([...mine, 'Bash(npm run build)', 'Bash(npm run lint)']);
    choose(switched, 'normal');
    expect((await runUpdate(switched, ['--yes'])).code).toBe(0);
    expect(allowed(switched)).toEqual(mine);
    const removed = await initialised(RELAXED, mine);
    expect((await runUninstall(removed, ['--yes'])).code).toBe(0);
    expect(read(removed, SETTINGS)).toBe(settingsWith(mine));
  });

  it('takes a rule out with its command, and every rule once guard-bash is off', async () => {
    const dir = await initialised(RELAXED);
    choose(dir, 'relaxed', { checkCommands: ['npm run lint'] });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(allowed(dir)).toEqual(['Bash(npm run lint)']);
    choose(dir, 'relaxed', { checkCommands: ['npm run lint'], optOut: ['guard-bash'] });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(allowed(dir)).toBeUndefined();
  });

  it('keeps a rule whose script is gone until init looks again', async () => {
    const dir = await initialised(RELAXED);
    expect((await runUpdate(dir, ['--yes'])).stderr).not.toContain('no such script');
    edit(dir, 'package.json', (text) => text.replace('"lint"', '"lint-old"'));
    const updated = await runUpdate(dir, ['--yes']);
    expect(updated.code).toBe(0);
    const gone = '"npm run lint" may run without asking, but package.json has no such script';
    expect(inOneLine(updated.stderr)).toContain(gone);
    const setup = { programs: { version: () => '99.0.0', selfTest: () => 0 } };
    expect(inOneLine((await runDoctor(dir, [], setup)).stdout)).toContain(gone);
    expect(allowed(dir)).toEqual(RULES);
    expect((await runInit(dir, RELAXED)).code).toBe(0);
    expect(allowed(dir)).toEqual(RULES.slice(0, 2));
    expect(recorded(dir)).toEqual(CHECKS.slice(0, 2));
  });

  it('keeps the rules without a question when the lock is lost', async () => {
    const dir = await initialised(RELAXED);
    rmSync(path.join(dir, path.dirname(CONFIG), 'lock.json'));
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(allowed(dir)).toEqual(RULES);
  });

  it('says that they stay when the lock that recorded them is lost', async () => {
    const dir = await initialised(RELAXED);
    rmSync(path.join(dir, path.dirname(CONFIG), 'lock.json'));
    const left = await runInit(dir, ['--yes', '--permissions', 'normal']);
    for (const { code, stderr } of [left, await runUpdate(dir, ['--yes'])]) {
      expect(code, stderr).toBe(0);
      expect(inOneLine(stderr)).toContain(`${RULES.join(', ')} stay in ${SETTINGS}`);
    }
    expect(allowed(dir)).toEqual(RULES);
  });
});

describe('doctor on a relaxed project', () => {
  it('finds nothing new, and reports a preset whose module is left out', async () => {
    const setup = { programs: { version: () => '99.0.0', selfTest: () => 0 } };
    const dir = await initialised(RELAXED);
    const plain = await initialised(['--yes']);
    expect((await runDoctor(dir, [], setup)).code).toBe((await runDoctor(plain, [], setup)).code);
    configure(dir, { modules: { add: [], remove: ['permissions'] } });
    const said = inOneLine((await runDoctor(dir, [], setup)).stdout);
    expect(said).toContain('options.permissions.preset is relaxed, but the permissions part is off');
    expect(said).toContain('fewer questions than Claude Code asks');
  });
});
