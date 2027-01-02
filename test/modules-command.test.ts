import { existsSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { exactHash } from '../src/core/hash.js';
import { partsOf } from '../src/core/parts.js';
import { reportSchema } from '../src/core/report-schema.js';
import { fixtureCopy, tempDir } from './helpers.js';
import { type InitRan, type InitSetup, KIT, runInit, runModules, runUpdate } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { offWords, project } from './modules-same.js';
import { CONFIG, configure, edit, LOCK, read, reportOf } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const DECISIONS = 'docs/decisions.md';

const onTerminal = (...answers: (string | boolean | undefined)[]): InitSetup => ({
  interactive: true,
  answers,
});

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
    const parts = partsOf(KIT);
    expect(lines).toHaveLength(parts.length);
    for (const { manifest, pack } of parts) {
      const line = lines.find((text) => text.includes(` ${manifest.id} `));
      expect(line, manifest.id).toContain(manifest.description);
      const fits = pack === undefined || manifest.id === 'typescript-rules';
      const on = manifest.id !== 'knowledge' && manifest.presets.includes('medium') && fits;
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
    expect(stdout).toContain(`run ${npxLine('setup')}`);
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
    expect(stderr).toContain(`"${id}" is not a part`);
    expect(stderr).toContain(hint);
  });

  it.each([['on'], ['enable'], ['remove knowledge']])('refuses the words %s', async (words) => {
    const { code, stderr } = await unchangedBy(await project('medium'), [...words.split(' '), '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain('takes on or off, and the name of one part');
  });

  it('refuses a project without a config, as update does', async () => {
    const { code, stderr } = await unchangedBy(fixtureCopy('ts-app').dir, ['enable', 'knowledge', '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain(npxLine('setup'));
  });
});

describe('modules shows the plan and asks before it writes', () => {
  it('asks on a terminal, and writes nothing after a no or a cancel', async () => {
    const dir = await project('medium');
    for (const answer of ['no', undefined]) {
      const ran = await unchangedBy(dir, ['disable', 'knowledge'], onTerminal(answer));
      expect(ran.asked).toEqual([expect.stringContaining('Turn knowledge off?')]);
      expect(ran.transcript).toMatch(/Gone[^]*Turn knowledge off/u);
      expect(ran.stdout).toContain('Stopped. Nothing was written.');
      expect(ran.code).toBe(1);
    }
    expect((await runModules(dir, ['disable', 'knowledge'], onTerminal('yes'))).code).toBe(0);
    expect(existsSync(path.join(dir, WHY))).toBe(false);
  });

  it.each([[''], ['--json']])('needs --yes without a terminal %s', async (flag) => {
    const flags = flag === '' ? [] : [flag];
    const ran = await unchangedBy(await project('medium'), ['disable', 'knowledge', ...flags]);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('parts: needs a yes to write');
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
    await runModules(dir, ['enable', 'knowledge'], { ...onTerminal(true, 'yes'), whileAsking });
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
    expect(existsSync(path.join(dir, '.claude/skills/decide/SKILL.md'))).toBe(false);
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

  it('says which files go, and once that the documents stay', async () => {
    const { stdout } = await unchangedBy(await project('medium'), ['disable', 'knowledge', '--dry-run']);
    expect(stdout).toContain(`\n  removes   ${WHY}\n`);
    expect(stdout).toContain(
      `\n  stays     docs/adr/0000-template.md, ${DECISIONS}, docs/glossary.md: yours to keep\n`,
    );
  });

  it('has --restore name the module that brings a file back', async () => {
    const dir = await project('medium');
    await runModules(dir, ['disable', 'knowledge', '--yes']);
    const before = projectText(dir);
    const { code, stderr } = await runUpdate(dir, ['--yes', '--restore', WHY]);
    expect(code).toBe(1);
    expect(stderr).toContain('belongs to knowledge, a part that is off');
    expect(stderr).toContain(`run ${npxLine('parts', 'on', 'knowledge')}`);
    expect(projectText(dir)).toBe(before);
  });

  it('asks before it takes the guards out', async () => {
    const ran = await unchangedBy(await project('medium'), ['disable', 'safety'], onTerminal('no'));
    expect(ran.stderr).toBe('');
    expect(ran.asked).toEqual([expect.stringMatching(/^Turn safety off\?/u)]);
    expect(ran.defaults).toEqual(['no']);
  });
});

describe('modules enable leaves out what the user once deleted', () => {
  it('names each file, whose --restore then brings it back', async () => {
    const dir = await project('medium');
    unlinkSync(path.join(dir, WHY));
    edit(dir, 'AGENTS.md', (text) =>
      text.replace(/<!-- acmekit:begin knowledge -->[^]*?<!-- acmekit:end knowledge -->\n/u, ''),
    );
    await runUpdate(dir, ['--yes']);
    await runModules(dir, ['disable', 'knowledge', '--yes']);
    const { code, stdout } = await runModules(dir, ['enable', 'knowledge', '--yes']);
    expect(code).toBe(0);
    expect(stdout.split('\n').filter((line) => line.startsWith('  left out'))).toEqual([
      `  left out  ${WHY}: you deleted it; update --restore ${WHY} brings it back`,
      '  left out  AGENTS.md (knowledge): you deleted it; update --restore AGENTS.md brings it back',
    ]);
    expect(existsSync(path.join(dir, WHY))).toBe(false);
    for (const file of [WHY, 'AGENTS.md']) {
      expect((await runUpdate(dir, ['--yes', '--restore', file])).code).toBe(0);
    }
    expect(existsSync(path.join(dir, WHY))).toBe(true);
    expect(read(dir, 'AGENTS.md')).toContain('acmekit:begin knowledge');
  });

  it('names nothing another module left out', async () => {
    const dir = await project('medium', '-architecture-map');
    unlinkSync(path.join(dir, WHY));
    await runUpdate(dir, ['--yes']);
    const { stdout } = await runModules(dir, ['enable', 'architecture-map', '--yes']);
    expect(stdout).not.toContain('left out');
  });
});

describe('a module another one needs', () => {
  it('refuses to turn base off, and names uninstall', async () => {
    const { code, stderr } = await unchangedBy(await project('medium'), ['disable', 'base', '--yes']);
    expect(code).toBe(1);
    expect(stderr).toContain('base stays on, since every other part needs it');
    expect(stderr).toContain(`run ${npxLine('remove')}`);
  });

  it('is base, turn for the three that speak at the end of a turn, and feature-memory for the first task', () => {
    const needing = (id: string): string[] =>
      [...KIT.modules.values()]
        .map((kit) => kit.manifest)
        .flatMap((one) => (one.requires.includes(id) ? [one.id] : []));
    const needed = [...KIT.modules.values()].flatMap(({ manifest }) => manifest.requires);
    expect([...new Set(needed)].sort()).toEqual(['base', 'feature-memory', 'turn']);
    expect(needing('turn').sort()).toEqual(['feature-memory', 'proof', 'stop-check']);
    expect(needing('feature-memory')).toEqual(['first-task']);
  });

  it('stays on while the first task needs it, and goes once that is off', async () => {
    const dir = await project('small', '+first-task');
    const refused = await unchangedBy(dir, ['disable', 'feature-memory', '--yes']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('keep feature-memory, or also remove first-task');
    expect((await runModules(dir, ['disable', 'first-task', '--yes'])).code).toBe(0);
    expect((await runModules(dir, ['disable', 'feature-memory', '--yes'])).code).toBe(0);
    expect(configOf(dir).modules).toMatchObject({ remove: ['first-task', 'feature-memory'] });
  });

  it('is turned on with it after a yes, and nothing changes without one', async () => {
    const dir = await project('small', offWords('small', 'base'));
    const refused = await unchangedBy(dir, ['enable', 'knowledge']);
    expect(refused.stderr).toContain('knowledge needs base');
    const asked = await unchangedBy(dir, ['enable', 'knowledge'], onTerminal(false));
    expect(asked.asked).toEqual(['knowledge needs base. Turn on both?']);
    expect([asked.code, asked.defaults]).toEqual([1, [true]]);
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
    const ran = await runModules(dir, ['enable', 'stop-check'], onTerminal(answer, 'yes'));
    expect(ran.asked[0]).toBe('Run npm run test each time Claude wants to stop?');
    expect(ran.defaults[0]).toBe(false);
    expect(configOf(dir).options['stop-check']).toEqual({ 'checks.stop': command });
    expect(JSON.parse(read(dir, LOCK))).toMatchObject({
      modules: expect.arrayContaining(['stop-check', 'turn']) as string[],
    });
  });

  it('writes nothing when the question is cancelled', async () => {
    const dir = await project('medium');
    const ran = await unchangedBy(dir, ['enable', 'stop-check'], onTerminal(undefined));
    expect([ran.code, ran.asked.length]).toEqual([1, 1]);
    expect(ran.stdout).toContain('Stopped. Nothing was written.');
    expect(ran.stderr).toBe('');
  });

  it('records the answer beside the format tools, where the config has none yet', async () => {
    const dir = await project('medium');
    edit(dir, CONFIG, (text) => {
      const config = JSON.parse(text) as Config;
      return JSON.stringify({ ...config, options: {} }, null, 2);
    });
    await runModules(dir, ['enable', 'stop-check'], onTerminal(true, 'yes'));
    expect(configOf(dir).options).toEqual({
      'format-on-edit': { formatters: ['prettier'], linters: ['eslint'] },
      'stop-check': { 'checks.stop': ['npm', 'run', 'test'] },
    });
  });

  it('leaves the check off with --yes, and says how to turn it on', async () => {
    const dir = await project('medium');
    const { stdout } = await runModules(dir, ['enable', 'stop-check', '--yes']);
    expect(configOf(dir).options['stop-check']).toBeUndefined();
    expect(stdout).toContain('The stop check is off');
  });
});
