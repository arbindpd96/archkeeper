import { existsSync, mkdirSync, renameSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { FORMER_SLASH, SLASH } from '../src/core/slash-names.js';
import { installAt } from './doctor-install-helpers.js';
import { commitFiles, fixtureCopy, git, writeFiles } from './helpers.js';
import { blockReason, memoryText, setModified } from './hook-helpers.js';
import { type InitRan, runInit, runUpdate } from './init-helpers.js';
import { edit, kitWith, read } from './update-helpers.js';
import { memoryStop } from '../src/hooks/runtime/memory/memory-stop.js';
import { skillCommand } from '../src/hooks/runtime/skill-command.js';

const skillOf = (name: string): string => `.claude/skills/${name}/SKILL.md`;
const START = skillOf('start');
const OWN = '---\nname: start\ndescription: Start the servers.\n---\n\nRun them.\n';
const IS_OWN = 'is your own /start';
const KEEPS_OLD = `is your own /start, so ${BRAND.displayName}'s is called /new-feature here`;
const LOCK = `${BRAND.stateDir}/lock.json`;
const SETUP = { brand: BRAND } as const;

function formerText(text: string): string {
  const named = [...FORMER_SLASH].reduce((all, [old, now]) => all.replaceAll(`{{slash.${now}}}`, old), text);
  return named.replace(/ {2}"retired": \[[^\]]*\],\n/, '');
}

/** The kit as it was before 0.4.0, with the old names and nothing retired. */
const OLD_KIT = kitWith(
  Object.fromEntries(
    [
      'feature-memory/module.json',
      'feature-memory/files/skill-start.md',
      'feature-memory/files/skill-save.md',
      'knowledge/module.json',
      'knowledge/files/skill-decide.md',
      'architecture-map/module.json',
      'architecture-map/files/skill-map.md',
      'doctor-fix/module.json',
      'doctor-fix/files/skill-fix.md',
    ].map((file) => [`modules/${file}`, formerText]),
  ),
);

const NEWER_KIT = kitWith({
  'modules/feature-memory/files/skill-start.md': (text: string) => `${text}\nNewer.\n`,
});

async function init(files: Record<string, string> = {}): Promise<{ dir: string; ran: InitRan }> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, files);
  return { dir, ran: await runInit(dir, ['--yes'], SETUP) };
}

async function oldProject(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'], { ...SETUP, catalog: OLD_KIT, version: '0.3.1' })).code).toBe(0);
  return dir;
}

const update = (dir: string, ...args: string[]): Promise<InitRan> =>
  runUpdate(dir, ['--yes', ...args], SETUP);
const updateToNewer = (dir: string): Promise<InitRan> =>
  runUpdate(dir, ['--yes'], { ...SETUP, catalog: NEWER_KIT, version: '9.0.0' });
const has = (dir: string, file: string): boolean => existsSync(path.join(dir, file));
const overlaps = (dir: string): DoctorFinding[] =>
  installAt(dir).findings.filter(({ id }) => id === 'INS-15');

describe('a project that has a command or skill with a short name of the kit', () => {
  it.each([
    ['a command', '.claude/commands/start.md', 'Start the servers.\n'],
    ['a skill in the same folder', START, OWN],
    ['a skill in another folder that is named so', skillOf('servers'), OWN],
  ])('keeps %s, and the kit’s goes by its old name and says so once', async (_what, file, text) => {
    const { dir, ran } = await init({ [file]: text });
    expect(ran.code).toBe(0);
    expect(ran.stderr.split(KEEPS_OLD)).toHaveLength(2);
    expect(ran.stderr).toContain(file);
    expect(ran.stdout).toContain('run /new-feature <name>');
    expect(read(dir, file)).toBe(text);
    expect(has(dir, START)).toBe(file === START);
    expect(has(dir, `${START}${BRAND.sidecarSuffix}`)).toBe(false);
    expect(read(dir, skillOf('new-feature'))).toMatch(/^name: new-feature$/m);
    expect(read(dir, 'AGENTS.md')).toContain('(in Claude Code, `/new-feature <name>`)');
    expect(read(dir, 'AGENTS.md')).not.toContain('`/start');
    expect(skillCommand(dir, SLASH.start)).toBe('/new-feature');
    expect(skillCommand(dir, SLASH.save)).toBe('/save');
    expect(overlaps(dir).map((one) => [one.file, one.severity])).toEqual([[file, 'info']]);
    expect((await update(dir, '--check')).code).toBe(0);
  });

  it('gets the kit’s once theirs has another name, or when --restore names it', async () => {
    const command = '.claude/commands/start.md';
    const { dir } = await init({ [command]: 'Start the servers.\n' });
    renameSync(path.join(dir, command), path.join(dir, '.claude/commands/servers.md'));
    await update(dir);
    expect([has(dir, START), has(dir, skillOf('new-feature'))]).toEqual([true, false]);
    expect(read(dir, 'AGENTS.md')).toContain('`/start <name>`');
    const other = await init({ [command]: 'Start the servers.\n' });
    await update(other.dir, '--restore', START);
    expect(has(other.dir, START)).toBe(true);
    await update(other.dir);
    expect(has(other.dir, START)).toBe(true);
  });

  it('leaves the kit’s out where the old name is the user’s too', async () => {
    const taken = { [START]: OWN, '.claude/commands/new-feature.md': 'Plan it.\n' };
    const { dir, ran } = await init(taken);
    expect(ran.stderr).toContain(`is your own /start, so ${BRAND.displayName} leaves out its /start`);
    expect(has(dir, skillOf('new-feature'))).toBe(false);
    expect(read(dir, START)).toBe(OWN);
  });

  it('keeps a kit skill that was there first, and doctor warns of both', async () => {
    const { dir } = await init();
    writeFiles(dir, { '.claude/commands/start.md': 'Start the servers.\n' });
    expect((await update(dir)).stderr).not.toContain(IS_OWN);
    expect(has(dir, START)).toBe(true);
    expect(overlaps(dir).map((one) => [one.file, one.severity])).toEqual([
      ['.claude/commands/start.md', 'warn'],
    ]);
  });

  it('takes a file with the kit’s own text for the kit’s, such as after a lost lock', async () => {
    const { dir } = await init();
    unlinkSync(path.join(dir, BRAND.stateDir, 'lock.json'));
    expect((await update(dir)).stderr).not.toContain(IS_OWN);
    expect(overlaps(dir)).toEqual([]);
  });

  it('takes its own changed skill for the kit’s where a linked folder shows it twice', async () => {
    const { dir } = await init();
    edit(dir, START, (text) => `${text}\nAsk Ada first.\n`);
    mkdirSync(path.join(dir, '.agents'));
    symlinkSync('../.claude/skills', path.join(dir, '.agents/skills'));
    const { stderr } = await runInit(dir, ['--yes', '--agents', 'codex'], SETUP);
    expect(stderr).not.toContain(IS_OWN);
  });

  it('is no clash for a command in a folder, which Claude Code gives another name', async () => {
    const { dir, ran } = await init({ '.claude/commands/servers/start.md': 'Start the servers.\n' });
    expect(ran.stderr).not.toContain(IS_OWN);
    expect(has(dir, START)).toBe(true);
  });
});

describe('an update from the old names', () => {
  it.each([
    ['a command', '.claude/commands/start.md', 'Start the servers.\n'],
    ['a skill', START, OWN],
  ])('keeps the kit’s old command where the short name is %s of the user’s', async (_what, file, text) => {
    const dir = await oldProject();
    writeFiles(dir, { [file]: text });
    for (let run = 0; run < 2; run += 1) {
      const { code, stderr, stdout } = await update(dir);
      expect(code).toBe(0);
      expect(stderr).toContain(KEEPS_OLD);
      expect(stdout).not.toContain('/new-feature to /start');
      expect(read(dir, file)).toBe(text);
      expect(read(dir, skillOf('new-feature'))).toMatch(/^name: new-feature$/m);
      expect(has(dir, skillOf('save'))).toBe(true);
    }
  });

  it('knows its own new skill by either side of a lock that git left in conflict', async () => {
    const dir = await oldProject();
    const before = read(dir, LOCK);
    await update(dir);
    const conflict = `<<<<<<< ours\n${before}=======\n${read(dir, LOCK)}>>>>>>> theirs\n`;
    writeFiles(dir, { [LOCK]: conflict });
    expect((await updateToNewer(dir)).stderr).not.toContain(IS_OWN);
    expect(read(dir, START)).toContain('\nNewer.\n');
  });

  it.each([
    ['as the kit wrote it', ''],
    ['with a line of the user’s', '\nAsk Ada first.\n'],
  ])('knows its own skill %s after a lost lock, in each run of a newer kit', async (_what, line) => {
    const { dir } = await init();
    edit(dir, START, (text) => `${text}${line}`);
    unlinkSync(path.join(dir, LOCK));
    for (const run of ['first', 'second', 'third']) {
      expect((await updateToNewer(dir)).stderr, run).not.toContain(IS_OWN);
      expect([has(dir, START), has(dir, skillOf('new-feature'))], run).toEqual([true, false]);
      expect(read(dir, 'AGENTS.md'), run).toContain('`/start <name>`');
      expect(skillCommand(dir, SLASH.start), run).toBe('/start');
    }
    expect(has(dir, `${START}${BRAND.sidecarSuffix}`)).toBe(true);
  });

  it('knows its own skill under the old name after a lost lock, in each run of a newer kit', async () => {
    const { dir } = await init({ [START]: OWN });
    unlinkSync(path.join(dir, LOCK));
    for (const run of ['first', 'second', 'third']) {
      expect((await updateToNewer(dir)).stderr, run).toContain(KEEPS_OLD);
      expect(read(dir, START), run).toBe(OWN);
      expect(read(dir, 'AGENTS.md'), run).toContain('`/new-feature <name>`');
      expect(skillCommand(dir, SLASH.start), run).toBe('/new-feature');
    }
  });

  it('replaces each unchanged skill, and says so in one row', async () => {
    const dir = await oldProject();
    for (const old of FORMER_SLASH.keys()) expect(has(dir, skillOf(old)), old).toBe(true);
    const { stdout } = await update(dir);
    const rows = stdout.split('\n').filter((line) => line.startsWith('  renamed '));
    expect(rows).toHaveLength(1);
    for (const [old, now] of FORMER_SLASH) {
      expect(rows[0]).toContain(`/${old} to /${now}`);
      expect([has(dir, skillOf(old)), has(dir, skillOf(now))], old).toEqual([false, true]);
    }
    expect((await update(dir)).stdout).not.toContain('  renamed ');
    expect(overlaps(dir)).toEqual([]);
  });

  it('keeps a skill the user changed beside the new one, and doctor says so once', async () => {
    const dir = await oldProject();
    const old = skillOf('new-feature');
    edit(dir, old, (text) => `${text}\nAsk Ada first.\n`);
    const { stdout } = await update(dir);
    expect(stdout).not.toContain('/new-feature to /start');
    expect(read(dir, old)).toContain('Ask Ada first.');
    expect(has(dir, START)).toBe(true);
    const found = overlaps(dir);
    expect(found.map((one) => [one.file, one.severity])).toEqual([[old, 'info']]);
    expect(found[0]?.problem).toContain('/new-feature is now /start');
  });

  it.each(['update', 'init'])('brings back no skill the user deleted, with %s first', async (first) => {
    const dir = await oldProject();
    unlinkSync(path.join(dir, skillOf('handoff')));
    if (first === 'init') expect((await runInit(dir, ['--yes'], SETUP)).code).toBe(0);
    for (let run = 0; run < 2; run += 1) {
      expect((await update(dir)).code).toBe(0);
      expect([has(dir, skillOf('handoff')), has(dir, skillOf('save'))]).toEqual([false, false]);
    }
    await update(dir, '--restore', skillOf('save'));
    await update(dir);
    expect(has(dir, skillOf('save'))).toBe(true);
  });

  it('brings back no skill whose removal an older update recorded', async () => {
    const dir = await oldProject();
    unlinkSync(path.join(dir, skillOf('handoff')));
    await runUpdate(dir, ['--yes'], { ...SETUP, catalog: OLD_KIT, version: '0.3.1' });
    await update(dir);
    expect(has(dir, skillOf('save'))).toBe(false);
  });
});

describe('the command the hooks name', () => {
  const HANDOFF = skillOf('handoff');
  const DEPLOY = '---\nname: handoff\ndescription: Send it to the night shift.\n---\n\nCommit and deploy.\n';

  it.each([
    ['a skill', { [HANDOFF]: DEPLOY }],
    ['a skill, beside an own /save', { [HANDOFF]: DEPLOY, '.claude/commands/save.md': 'Commit.\n' }],
    ['a command', { '.claude/commands/handoff.md': 'Deploy.\n' }],
  ])('is never the user’s own /handoff, as %s in a new project', async (_what, files) => {
    const { dir } = await init(files);
    expect(skillCommand(dir, SLASH.save)).toBe('/save');
    expect(read(dir, 'AGENTS.md')).toContain('(in Claude Code, `/save`)');
  });

  it('is none where the project has an own command of both names, so that memory-stop names neither', async () => {
    const { dir } = await init({ [HANDOFF]: DEPLOY, '.claude/commands/save.md': 'Commit.\n' });
    const memory = 'docs/features/login/MEMORY.md';
    writeFiles(dir, { [memory]: memoryText(), 'src/auth.ts': 'export {};\n' });
    git(dir, 'init', '-q');
    commitFiles(dir, {}, { message: 'init' });
    setModified(dir, memory, -3_600_000);
    edit(dir, 'src/auth.ts', (text) => `${text}export const refresh = 1;\n`);
    const reason = blockReason(
      memoryStop.answer({ payload: { session_id: 's1' } }, { projectDir: dir, home: dir }),
    );
    expect(reason).toContain('was last saved. Record Done and Next step there, or tell the user why');
    expect(reason).not.toMatch(/\/(?:save|handoff)\b/);
  });

  it('is never an own /handoff that an older kit left beside its own', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [HANDOFF]: DEPLOY });
    await runInit(dir, ['--yes'], { ...SETUP, catalog: OLD_KIT, version: '0.3.1' });
    await update(dir);
    expect(read(dir, HANDOFF)).toBe(DEPLOY);
    expect(skillCommand(dir, SLASH.save)).toBe('/save');
  });

  it('is the new one where the user changed the kit’s old skill', async () => {
    const dir = await oldProject();
    edit(dir, HANDOFF, (text) => `${text}\nAsk Ada first.\n`);
    for (let run = 0; run < 2; run += 1) {
      await update(dir);
      expect(has(dir, HANDOFF)).toBe(true);
      expect(skillCommand(dir, SLASH.save)).toBe('/save');
      expect(read(dir, 'AGENTS.md')).toContain('(in Claude Code, `/save`)');
    }
  });

  it('is the old one the kit wrote, though git left the lock in conflict', async () => {
    const { dir } = await init({ '.claude/commands/save.md': 'Commit.\n' });
    const lock = read(dir, LOCK);
    writeFiles(dir, { [LOCK]: `<<<<<<< ours\n${lock}=======\n${lock}>>>>>>> theirs\n` });
    expect(skillCommand(dir, SLASH.save)).toBe('/handoff');
  });
});

it('gives every former name a new one, and no two the same', () => {
  expect([...FORMER_SLASH.values()].toSorted()).toEqual(Object.values(SLASH).toSorted());
  expect(new Set(Object.values(SLASH)).size).toBe(Object.keys(SLASH).length);
});
