import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exactHash } from '../src/core/hash.js';
import { reportSchema } from '../src/core/report-schema.js';
import { fixtureCopy, tempDir } from './helpers.js';
import { type InitRan, type InitSetup, KIT, runInit, runModules } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { project } from './modules-same.js';
import { CONFIG, configure, edit, read, reportOf } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const DECISIONS = 'docs/decisions.md';
const STOP_HOOK = `${TEST_BRAND.hookDir}/stop-check.mjs`;

const onTerminal = (...answers: (boolean | undefined)[]): InitSetup => ({ interactive: true, answers });

/** Runs `modules` and expects it to leave every project file as it was. */
async function unchangedBy(dir: string, args: string[], setup: InitSetup = {}): Promise<InitRan> {
  const before = projectText(dir);
  const ran = await runModules(dir, args, setup);
  expect(projectText(dir)).toBe(before);
  return ran;
}

interface Config {
  readonly modules?: object;
  readonly options: Readonly<Record<string, object>>;
}

const configOf = (dir: string): Config => JSON.parse(read(dir, CONFIG)) as Config;

describe('modules without words', () => {
  it('lists each module with its state and what it does, and writes nothing', async () => {
    const dir = await project('medium', '-knowledge');
    const { code, stdout } = await unchangedBy(dir, []);
    const lines = stdout.trimEnd().split('\n');
    expect(code).toBe(0);
    expect(lines).toHaveLength(KIT.modules.size);
    for (const { manifest } of KIT.modules.values()) {
      const line = lines.find((text) => text.includes(` ${manifest.id} `));
      expect(line, manifest.id).toContain(manifest.description);
      const on = manifest.id !== 'knowledge' && manifest.presets.includes('medium');
      expect(line?.trim().startsWith(on ? 'on ' : 'off '), manifest.id).toBe(true);
    }
  });

  it('says why a chosen module is left out, and gives the same as one JSON line', async () => {
    const dir = tempDir();
    await runInit(dir, ['--yes']);
    const { stdout } = await unchangedBy(dir, ['--json']);
    const report = reportSchema.parse(JSON.parse(stdout));
    if (report.command !== 'modules') throw new Error(`expected a modules report, got ${report.command}`);
    const format = report.modules.find(({ id }) => id === 'format-on-edit');
    expect(format).toMatchObject({ on: false, reason: expect.stringMatching(/./u) as string });
    expect((await runModules(dir)).stdout).toContain(`Left out: ${format?.reason ?? ''}.`);
  });

  it('lists every module as off where the kit is not set up, and says what to run', async () => {
    const { code, stdout } = await unchangedBy(fixtureCopy('ts-app').dir, []);
    expect(code).toBe(0);
    expect(stdout).not.toMatch(/^ +on /mu);
    expect(stdout).toContain(`run ${TEST_BRAND.binName} init`);
  });
});

describe('modules refuses what it cannot do, and changes nothing', () => {
  it.each([
    ['knowlege', 'the closest are knowledge'],
    ['stopcheck', 'the closest are stop-check'],
    ['safty', 'the closest are safety'],
  ])('names the closest modules to %s', async (id, hint) => {
    const { code, stderr } = await unchangedBy(await project('medium'), ['enable', id, '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain(`"${id}" is not a module`);
    expect(stderr).toContain(hint);
  });

  it.each([['enable'], ['remove knowledge']])('refuses the words %s', async (words) => {
    const { code, stderr } = await unchangedBy(await project('medium'), [...words.split(' '), '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain('takes enable or disable and one module');
  });

  it('refuses a project without a config, as update does', async () => {
    const { code, stderr } = await unchangedBy(fixtureCopy('ts-app').dir, ['enable', 'knowledge', '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain('init');
  });
});

describe('modules shows the plan and asks before it writes', () => {
  it('asks on a terminal, and writes nothing after a no or a cancel', async () => {
    const dir = await project('medium');
    for (const answer of [false, undefined]) {
      const ran = await unchangedBy(dir, ['disable', 'knowledge'], onTerminal(answer));
      expect(ran.asked).toEqual(['Apply this plan?']);
      expect(ran.transcript).toMatch(/Plan:[^]*Apply this plan/u);
      expect(ran.stdout).toContain('Cancelled. Nothing was written.');
      expect(ran.code).toBe(1);
    }
    expect((await runModules(dir, ['disable', 'knowledge'], onTerminal(true))).code).toBe(0);
    expect(existsSync(path.join(dir, WHY))).toBe(false);
  });

  it.each([[''], ['--json']])('needs --yes without a terminal %s', async (flag) => {
    const flags = flag === '' ? [] : [flag];
    const ran = await unchangedBy(await project('medium'), ['disable', 'knowledge', ...flags]);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('modules: needs a yes to write');
  });

  it('prints the diff with --dry-run, and one report with --json', async () => {
    const dir = await project('medium');
    const dry = await unchangedBy(dir, ['disable', 'knowledge', '--dry-run']);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('Dry run: nothing was written.');
    expect(dry.stdout).toMatch(/^\+.*"knowledge"/mu);
    const { stdout } = await runModules(dir, ['disable', 'knowledge', '--json', '--yes']);
    const report = reportOf(stdout);
    expect(report).toMatchObject({ exitCode: 0, config: { changed: true }, applied: { changed: true } });
    expect(report.modules).not.toContain('knowledge');
  });

  it('keeps a change made to the config while a question waits', async () => {
    const dir = await project('medium');
    configure(dir, { modules: { add: [], remove: ['base'] } });
    const whileAsking = (question: string): void => {
      if (question.includes('needs base')) {
        configure(dir, { modules: { add: [], remove: ['base', 'architecture-map'] } });
      }
    };
    await runModules(dir, ['enable', 'knowledge'], { ...onTerminal(true, true), whileAsking });
    expect(configOf(dir).modules).toEqual({ add: ['knowledge', 'base'], remove: ['architecture-map'] });
  });
});

describe("modules disable keeps what is the user's", () => {
  it('keeps a changed file and says so, and the documents the user writes in', async () => {
    const dir = await project('medium');
    edit(dir, WHY, (text) => `${text}\nAsk Ada.\n`);
    edit(dir, DECISIONS, (text) => `${text}\nWe chose Postgres.\n`);
    const [why, decisions] = [read(dir, WHY), read(dir, DECISIONS)];
    const { stdout } = await runModules(dir, ['disable', 'knowledge', '--yes']);
    expect(stdout.split('\n').some((line) => line.startsWith('  kept ') && line.includes(WHY))).toBe(true);
    expect(read(dir, WHY)).toBe(why);
    expect(read(dir, DECISIONS)).toBe(decisions);
    expect(existsSync(path.join(dir, '.claude/skills/adr/SKILL.md'))).toBe(false);
  });

  it('keeps a block with a line the user changed, and their own lines around it', async () => {
    const dir = await project('medium');
    edit(
      dir,
      'AGENTS.md',
      (text) => `${text.replace("Use the glossary's terms", "Use Ada's terms")}\nMine.\n`,
    );
    const { stdout } = await runModules(dir, ['disable', 'knowledge', '--yes']);
    expect(stdout.split('\n').some((line) => /^ {2}kept .*AGENTS\.md/u.test(line))).toBe(true);
    expect(read(dir, 'AGENTS.md')).toContain("Use Ada's terms");
    expect(read(dir, 'AGENTS.md')).toContain('\nMine.\n');
  });

  it('backs up what it removes, and enable brings it back', async () => {
    const dir = await project('medium');
    const why = read(dir, WHY);
    const { stdout } = await runModules(dir, ['disable', 'knowledge', '--yes']);
    const backup = /A backup of what changed is in (\S+)\.\n/u.exec(stdout)?.[1] ?? '';
    const { paths } = JSON.parse(read(dir, `${backup}/manifest.json`)) as { paths: Record<string, unknown> };
    expect(paths[WHY]).toMatchObject({ type: 'file', blob: exactHash(why) });
    expect(paths).toHaveProperty([CONFIG]);
    await runModules(dir, ['enable', 'knowledge', '--yes']);
    expect(read(dir, WHY)).toBe(why);
  });

  it('asks before it takes the guards out', async () => {
    const ran = await unchangedBy(await project('medium'), ['disable', 'safety'], onTerminal(false));
    expect(ran.asked).toEqual(['Continue without safety?']);
    expect(ran.defaults).toEqual([false]);
  });
});

describe('a module another one needs', () => {
  it('names them and changes nothing without a yes', async () => {
    const dir = await project('small');
    const refused = await unchangedBy(dir, ['disable', 'base']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('base is needed by');
    for (const id of ['feature-memory', 'safety']) expect(refused.stderr).toContain(id);
    const asked = await unchangedBy(dir, ['disable', 'base'], onTerminal(false));
    expect(asked.asked).toEqual([expect.stringMatching(/^base is needed by .* too\?$/u)]);
    expect([asked.code, asked.defaults]).toEqual([1, [false]]);
  });

  it('turns on what the module needs after a yes', async () => {
    const dir = await project('small');
    await runModules(dir, ['disable', 'base', '--yes']);
    const refused = await unchangedBy(dir, ['enable', 'knowledge']);
    expect(refused.stderr).toContain('knowledge needs base');
    expect((await runModules(dir, ['enable', 'knowledge', '--yes'])).code).toBe(0);
    expect(configOf(dir).modules).toMatchObject({ add: ['knowledge', 'base'] });
  });
});

describe('modules enable stop-check', () => {
  it.each([
    [true, ['npm', 'run', 'test']],
    [false, []],
  ])('asks what init asks, and records the answer %s', async (answer, command) => {
    const dir = await project('medium');
    const ran = await runModules(dir, ['enable', 'stop-check'], onTerminal(answer, true));
    expect(ran.asked[0]).toContain('Turn on the stop check?');
    expect(ran.defaults[0]).toBe(false);
    expect(configOf(dir).options['stop-check']).toEqual({ 'checks.stop': command });
    expect(existsSync(path.join(dir, STOP_HOOK))).toBe(true);
  });

  it('writes nothing when the question is cancelled', async () => {
    const dir = await project('medium');
    const ran = await unchangedBy(dir, ['enable', 'stop-check'], onTerminal(undefined));
    expect([ran.code, ran.asked.length]).toEqual([1, 1]);
  });

  it('leaves the check off with --yes, and says how to turn it on', async () => {
    const dir = await project('medium');
    const { stdout } = await runModules(dir, ['enable', 'stop-check', '--yes']);
    expect(configOf(dir).options['stop-check']).toBeUndefined();
    expect(stdout).toContain('The stop check is off');
  });
});
