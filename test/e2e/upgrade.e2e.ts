import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { git, REPO_ROOT, writeFiles } from '../helpers.js';
import { USER_SETUP } from '../init-helpers.js';
import { reportOf, uninstallReportOf } from '../update-helpers.js';
import { type InstalledKit, makeKitAfter, Runner } from './kit.js';
import { type DoctorReport, errorsIn, Project } from './project.js';
import {
  applyUpgradeEdits,
  brokenFiles,
  conflictsIn,
  EDITED_HOOK,
  filesLeft,
  isSame,
  keepYours,
  lostLines,
  MAP,
  notBackedUp,
  OLD_SKILLS,
  ownLines,
  REWORDED,
  skillsIn,
  waitingIn,
} from './upgrade-edits.js';
import {
  AROUND,
  BLOCK_EDIT,
  DELETED_SKILL,
  OWN_MEMORY,
  readSettings,
  readText,
  SETTINGS,
  SETTINGS_COMMENT,
  snapshot,
  TEMPLATE_MEMORY,
  USER_SETTINGS,
} from './user-edits.js';

/** The tarball of the previous release; without it there is nothing to upgrade from. */
const FROM = process.env.KIT_E2E_FROM ?? '';
/** The tarballs to update to, one after the other; without them this repository's kit. */
const TO = (process.env.KIT_E2E_TO ?? '').split(path.delimiter).filter(Boolean);
if (FROM === '') {
  process.stdout.write(
    'upgrade.e2e.ts is skipped: name the tarball of the previous release in KIT_E2E_FROM.\n',
  );
}

const MEMORY = ['AGENTS.md', 'CLAUDE.md'];
const KEPT = [EDITED_HOOK, MAP, TEMPLATE_MEMORY, OWN_MEMORY];
const SETUPS = ['ts-app', 'py-app', 'own setup'] as const;
type Setup = (typeof SETUPS)[number];

const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit upgrade é ')));
const runner = new Runner(work);
let old: InstalledKit;
const newer: InstalledKit[] = [];

async function thisKit(): Promise<string> {
  const built = await runner.install((await runner.pack(REPO_ROOT)).tarball, 'this kit');
  const source = path.join(work, 'raised kit');
  makeKitAfter(old, built, source);
  return (await runner.pack(source)).tarball;
}

beforeAll(async () => {
  if (FROM === '') return;
  old = await runner.install(path.resolve(FROM), 'old kit');
  const tarballs = TO.length > 0 ? TO.map((file) => path.resolve(file)) : [await thisKit()];
  for (const [index, tarball] of tarballs.entries()) {
    newer.push(await runner.install(tarball, `newer kit ${String(index + 1)}`));
  }
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});

const outsideState = (dir: string): Map<string, string> =>
  new Map([...snapshot(dir)].filter(([file]) => !file.startsWith(`${BRAND.stateDir}/`)));

function projectOf(setup: Setup, name: string): Project {
  const project = new Project(runner, `${setup} ${name}`, setup === 'own setup' ? 'ts-app' : setup, '');
  if (setup !== 'own setup') return project;
  writeFiles(project.dir, USER_SETUP);
  git(project.dir, 'add', '-A');
  git(project.dir, 'commit', '-q', '-m', 'Own setup');
  return project;
}

/** The hand-written skills of test/fixtures/own-skills, each at the path of the kit's skill of its name. */
function ownSkills(): Record<string, string> {
  const folder = path.join(REPO_ROOT, 'test/fixtures/own-skills');
  return Object.fromEntries(
    readdirSync(folder).map((file) => [
      `.claude/skills/${path.basename(file, '.txt')}/SKILL.md`,
      readFileSync(path.join(folder, file), 'utf8'),
    ]),
  );
}

/** The older kit says what to do and touches nothing, whatever it is asked. */
async function checkRefusal(project: Project, older: InstalledKit): Promise<void> {
  const before = snapshot(project.dir);
  for (const command of ['update', 'init', 'uninstall']) {
    const ran = await project.kit(older, command, '--yes');
    expect(ran.code, command).toBe(1);
    expect(ran.stderr, command).toContain(`newer than this one (${older.version})`);
    expect(ran.stderr, command).toContain(`npx ${BRAND.npmName}@latest`);
  }
  expect((await project.kit(older, 'doctor')).code).toBe(1);
  expect(isSame(before, snapshot(project.dir))).toBe(true);
}

/** The errors `doctor` finds, by ID and file, with nothing written. */
async function doctorErrors(project: Project, kit: InstalledKit): Promise<string[]> {
  const before = snapshot(project.dir);
  const report = JSON.parse((await project.kit(kit, 'doctor', '--json')).stdout) as DoctorReport;
  expect(isSame(before, snapshot(project.dir))).toBe(true);
  const files = report.findings.filter(({ severity }) => severity === 'error').map(({ file }) => file ?? '');
  return errorsIn(report).map((id, index) => `${id} ${files[index] ?? ''}`);
}

/** One update: it reports what waits on disk, backs up what it touches, and a second one changes nothing. */
async function update(project: Project, kit: InstalledKit): Promise<ReturnType<typeof waitingIn>> {
  const { dir } = project;
  const before = snapshot(dir);
  const ran = await project.kit(kit, 'update', '--yes', '--json');
  const after = snapshot(dir);
  const waiting = waitingIn(after);
  const exitCode = waiting.sidecars.length + waiting.conflicts.length > 0 ? 2 : 0;
  expect(ran.code, ran.stderr).toBe(exitCode);
  const report = reportOf(ran.stdout);
  expect(report).toMatchObject({ exitCode, kit: { to: kit.version } });
  expect([report.sidecars.toSorted(), report.conflicts.toSorted()]).toEqual([
    waiting.sidecars,
    waiting.conflicts,
  ]);
  expect(notBackedUp(dir, before, after)).toEqual([]);
  for (const args of [['--yes'], ['--check']]) {
    expect((await project.kit(kit, 'update', ...args)).code, args.join(' ')).toBe(exitCode);
    expect(isSame(after, snapshot(dir)), args.join(' ')).toBe(true);
  }
  return waiting;
}

/** The user's work, around and inside what the kit wrote, is there to the byte. */
function checkUserWork(dir: string, own: Map<string, string[]>, edited: Map<string, string>): void {
  const now = snapshot(dir);
  expect(lostLines(own, now)).toEqual([]);
  // Deleted under its old name, the skill does not come back under the new one.
  for (const file of [OLD_SKILLS.deleted, DELETED_SKILL]) expect(now.has(file), file).toBe(false);
  for (const file of KEPT) {
    expect(now.get(file) === edited.get(file), file).toBe(true);
  }
  for (const file of MEMORY) {
    expect(readText(dir, file).startsWith(AROUND.above), file).toBe(true);
    expect(readText(dir, file), file).toContain(AROUND.below.slice(1));
  }
  expect(readText(dir, 'AGENTS.md')).toContain(`\n${REWORDED}\n`);
  expect(readText(dir, 'AGENTS.md')).toContain(`\n${BLOCK_EDIT.to}\n`);
  expect(readText(dir, skillsIn(edited).windows).replaceAll('\r\n', '')).not.toContain('\n');
}

/** Resolves what waits as the docs say, after which the kit calls the project current. */
async function finish(project: Project, kit: InstalledKit): Promise<void> {
  const { sidecars, conflicts } = waitingIn(snapshot(project.dir));
  keepYours(project.dir, conflicts);
  for (const file of sidecars) rmSync(path.join(project.dir, file));
  expect((await project.kit(kit, 'update', '--yes')).code).toBe(0);
  expect((await project.kit(kit, 'update', '--check')).code).toBe(0);
  expect(await doctorErrors(project, kit)).toEqual([`INS-08 ${EDITED_HOOK}`]);
}

function userSettings(setup: Setup): Record<string, unknown> {
  return setup === 'own setup'
    ? { ...USER_SETTINGS, permissions: { deny: ['Read(**/.env)'] } }
    : { ...USER_SETTINGS };
}

describe.skipIf(FROM === '').concurrent('update from the previous release', () => {
  it.each(SETUPS)('%s: keeps every byte of the user’s, and uninstall gives them back', async (setup) => {
    const project = projectOf(setup, 'edited');
    const { dir } = project;
    const original = outsideState(dir);
    expect((await project.kit(old, 'init', '--yes')).code).toBe(setup === 'own setup' ? 2 : 0);
    const written = snapshot(dir);
    const skills = skillsIn(written);
    applyUpgradeEdits(dir, skills);
    const edited = snapshot(dir);
    const own = ownLines(original, written, edited);
    let older = old;
    for (const kit of newer) {
      const { conflicts } = await update(project, kit);
      checkUserWork(dir, own, edited);
      // The user changed two places in AGENTS.md, and one change never makes two conflicts.
      expect(conflictsIn(readText(dir, 'AGENTS.md'))).toBeLessThanOrEqual(2);
      // Each conflict is an error where every session reads it, and a warning in a skill.
      const marked = conflicts
        .filter((file) => MEMORY.includes(file))
        .flatMap((file) => Array<string>(conflictsIn(readText(dir, file))).fill(`MEM-18 ${file}`));
      expect((await doctorErrors(project, kit)).toSorted()).toEqual([`INS-08 ${EDITED_HOOK}`, ...marked]);
      await checkRefusal(project, older);
      await finish(project, kit);
      checkUserWork(dir, own, edited);
      expect(brokenFiles(original, snapshot(dir))).toEqual([]);
      older = kit;
    }
    const removed = await project.kit(older, 'uninstall', '--yes', '--json');
    expect(removed.code, removed.stderr).toBe(2);
    expect(uninstallReportOf(removed.stdout).kept.map((kept) => kept.path)).toContain(EDITED_HOOK);
    checkUserWork(dir, own, edited);
    expect(brokenFiles(original, snapshot(dir))).toEqual([]);
    const kept = [...KEPT, skills.edited, skills.windows, ...MEMORY];
    expect([...outsideState(dir).keys()]).toEqual(filesLeft(original, kept));
    expect(readSettings(dir)).toEqual(userSettings(setup));
    expect(readText(dir, SETTINGS)).toContain(SETTINGS_COMMENT);
    expect(readText(dir, 'CLAUDE.md')).not.toContain(BRAND.markerPrefix);
  });

  it('skills of the user’s own with kit names, settled with the old kit: no merge, and --force leaves them', async () => {
    const project = new Project(runner, 'own skills', 'ts-app', '');
    const { dir } = project;
    const own = ownSkills();
    writeFiles(dir, own);
    const isTheirs = (): boolean => Object.entries(own).every(([file, text]) => readText(dir, file) === text);
    const settle = async (kit: InstalledKit): Promise<void> => {
      for (const file of waitingIn(snapshot(dir)).sidecars) rmSync(path.join(dir, file));
      expect((await project.kit(kit, 'update', '--yes')).code).toBe(0);
    };
    expect((await project.kit(old, 'init', '--yes')).code).toBe(2);
    await settle(old);
    let last = old;
    for (const kit of newer) {
      expect((await update(project, kit)).conflicts).toEqual([]);
      expect(isTheirs()).toBe(true);
      await settle(kit);
      last = kit;
    }
    expect((await project.kit(last, 'uninstall', '--yes', '--force')).code).toBe(2);
    expect(isTheirs()).toBe(true);
  });

  it.each(['ts-app', 'py-app'] as const)(
    '%s without a change: nothing waits, and all goes',
    async (setup) => {
      const project = projectOf(setup, 'plain');
      const original = outsideState(project.dir);
      expect((await project.kit(old, 'init', '--yes')).code).toBe(0);
      let older = old;
      for (const kit of newer) {
        expect(await update(project, kit)).toEqual({ sidecars: [], conflicts: [] });
        expect(await doctorErrors(project, kit)).toEqual([]);
        older = kit;
      }
      expect((await project.kit(older, 'uninstall', '--yes')).code).toBe(0);
      expect(isSame(original, outsideState(project.dir))).toBe(true);
    },
  );
});
