import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CheckFacts, checkPage } from '../src/cli/check-screen.js';
import type { Theme } from '../src/cli/look/theme.js';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { takesDraft } from '../src/core/fix/by-hand.js';
import { LOCAL_SETTINGS_FILE } from '../src/core/targets.js';
import { calmPrograms, installed } from './doctor-install-helpers.js';
import { realTemp, writeFiles } from './helpers.js';
import { runDoctor } from './init-helpers.js';
import { plainTheme, shownLines } from './look-helpers.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';

const UPDATE = `npx ${BRAND.npmName} update`;
const CHECK = `npx ${BRAND.npmName} check`;
const GONE: DoctorFinding = {
  ...{ id: 'MEM-01', severity: 'error', file: 'CLAUDE.md', line: 16, local: false },
  problem: '@docs/style-guide.md does not exist.',
  why: 'Claude Code skips it and says nothing.',
  fix: 'correct the path, or delete the line.',
};
const SCRIPT: DoctorFinding = {
  ...{ id: 'MEM-15', severity: 'warn', file: 'AGENTS.md', line: 42, local: false },
  problem: 'package.json has no script "e2e".',
  why: 'Claude runs it and fails.',
  fix: 'name the script you have.',
};
const HOOK: DoctorFinding = {
  ...{ id: 'INS-02', severity: 'error', file: '.claude/settings.json', line: null, local: false },
  problem: 'the guard for commands is not registered.',
  why: 'nothing checks the commands Claude runs.',
  fix: `run ${UPDATE}, then ${BRAND.npmName} is complete again.`,
};
const NODE: DoctorFinding = {
  ...{ id: 'INS-10', severity: 'warn', file: null, line: null, local: true },
  problem: 'Node.js 20 is too old for the hooks.',
  why: 'the hooks need 22.',
  fix: 'install Node.js 22 or newer.',
};
const SIZE: DoctorFinding = {
  ...{ id: 'MEM-13', severity: 'info', file: 'CLAUDE.md', line: null, local: false },
  problem: 'memory files load about 900 tokens in every session (estimate): CLAUDE.md 900.',
  why: 'this context is spent before any work starts.',
  fix: 'nothing is required.',
};

const NEWER: DoctorFinding = {
  ...{ id: 'INS-04', severity: 'info', file: null, line: null, local: false },
  problem: 'an update would change 5 files.',
  why: 'the project has changed since setup.',
  fix: `run ${UPDATE}.`,
};

const GOOD: CheckFacts = {
  folder: 'webshop',
  isSetUp: true,
  score: { value: 100, partial: false },
  findings: [SIZE],
  problems: 0,
  hasUncounted: false,
  isVerbose: false,
};
const SOME: CheckFacts = {
  ...GOOD,
  score: { value: 76, partial: false },
  findings: [GONE, HOOK, NODE, SCRIPT, SIZE],
  problems: 4,
  drafts: '/fix',
};

const screen =
  (facts: CheckFacts) =>
  (theme: Theme): string =>
    checkPage(theme, facts, BRAND);
const textOf = (facts: CheckFacts): string => screen(facts)(plainTheme(80));

checkScreens({
  'check-good': screen(GOOD),
  'check-findings': screen(SOME),
  'check-verbose': screen({ ...SOME, isVerbose: true }),
  'check-note': screen({ ...GOOD, findings: [SIZE, NEWER] }),
  'check-notes': screen({ ...GOOD, findings: [SIZE, NEWER, { ...NEWER, id: 'INS-10' }] }),
  'check-not-set-up': screen({
    ...GOOD,
    isSetUp: false,
    score: { value: null, partial: false },
    findings: [],
  }),
});

describe('the screen of check', () => {
  it('shows three findings and counts the rest, a note neither among them nor in the number', () => {
    const text = textOf(SOME);
    expect(text).toContain('4 findings');
    expect(text).toContain('and 1 more. See them all with:');
    expect(text).not.toContain('900 tokens');
    expect(text).not.toContain(GONE.why);
  });

  it('always shows what --live saw, which takes no place from the findings and counts as no note', () => {
    const ran = { ...NODE, id: 'INS-23', severity: 'info', problem: 'the hook ran.' } as const;
    const among = textOf({ ...SOME, findings: [...SOME.findings, ran] });
    expect(among).toContain(ran.problem);
    expect(among).toContain('and 1 more. See them all with:');
    const alone = textOf({ ...GOOD, findings: [SIZE, ran] });
    expect(alone).toContain(ran.problem);
    expect(alone).toContain('All good. Nothing to do.');
    const failed = { ...ran, severity: 'error' } as const;
    const fourth = textOf({ ...SOME, findings: [...SOME.findings, failed], problems: 5 });
    expect(fourth).toContain(failed.problem);
    expect(fourth).toContain('and 1 more. See them all with:');
  });

  it('puts a likely secret before other warnings', () => {
    const secret = { ...SCRIPT, id: 'MEM-26', problem: 'this may be a secret.' };
    const text = textOf({ ...SOME, findings: [SCRIPT, secret], problems: 2 });
    expect(text.indexOf(secret.problem)).toBeLessThan(text.indexOf(SCRIPT.problem));
  });

  it('puts a missing guard, hooks switched off and hidden characters before errors', () => {
    const guard = { ...NODE, problem: 'this file does not register guard-bash.' };
    const off = { ...HOOK, id: 'INS-08', severity: 'warn', file: LOCAL_SETTINGS_FILE, problem: 'hooks off.' };
    const hidden = { ...SCRIPT, id: 'MEM-27', problem: 'hidden characters.' };
    const text = textOf({ ...SOME, findings: [GONE, HOOK, guard, off as DoctorFinding, hidden] });
    for (const { problem } of [guard, off, hidden]) expect(text).toContain(problem);
  });

  it('leaves hooks of an older version, normal after an upgrade, behind an error', () => {
    const older: DoctorFinding = { ...HOOK, id: 'INS-08', severity: 'warn', problem: 'an older hook.' };
    const text = textOf({ ...SOME, findings: [older, GONE], problems: 2 });
    expect(text.indexOf(GONE.problem)).toBeLessThan(text.indexOf(older.problem));
  });

  it('shows one finding of each check before a second of one', () => {
    const gone = [1, 2, 3].map((line) => ({ ...GONE, line, problem: `import ${String(line)} is gone.` }));
    const text = textOf({ ...SOME, findings: [...gone, SCRIPT], problems: 4 });
    expect(text).toContain(SCRIPT.problem);
    expect(text).toContain('import 2 is gone.');
    expect(text).not.toContain('import 3 is gone.');
    expect(text).toContain('and 1 more.');
  });

  it('shows a single note, and points to several, in place of saying that all is good', () => {
    const left = { ...SIZE, id: 'INS-10', problem: 'no guard protects the project.' };
    const one = textOf({ ...GOOD, findings: [SIZE, left] });
    expect(one).toMatch(/no guard protects the project\.[^]*No errors or warnings\.\n/u);
    expect(one).not.toMatch(/All good|--verbose|900 tokens/u);
    const two = textOf({ ...GOOD, findings: [SIZE, left, left] });
    expect(two).toContain(`No errors or warnings. 2 notes to read:\n   ${CHECK} --verbose\n`);
    expect(two).not.toContain(left.problem);
    expect(textOf({ ...GOOD, findings: [left, left], isVerbose: true })).toContain('2 notes to read.\n');
    expect(textOf({ ...GOOD, findings: [SIZE, { ...SIZE, id: 'INS-02' }] })).toContain('All good.');
  });

  it('says what the score counts, and when a problem does not count', () => {
    const uncounted = 'do not count.';
    expect(textOf(SOME)).toContain('Your notes: 76 of 100');
    expect(textOf(SOME)).not.toContain(uncounted);
    expect(textOf({ ...SOME, hasUncounted: true })).toContain(uncounted);
    expect(textOf({ ...GOOD, hasUncounted: true })).not.toContain(uncounted);
  });

  it('names the check and a local finding with --verbose, as a script gets them', () => {
    const text = textOf({ ...SOME, isVerbose: true });
    expect(text).toContain(`${GONE.problem} (MEM-01)\n`);
    expect(text).toContain(`${NODE.problem} (INS-10) (local)\n`);
    expect(textOf(SOME)).not.toContain('(MEM-01)');
  });

  it('says what was not checked where the lock cannot be read', () => {
    const lock = { ...HOOK, id: 'INS-03', why: 'until then the files are not checked.' };
    expect(textOf({ ...SOME, findings: [lock], problems: 1 })).toContain(lock.why);
  });

  it('never says that all is good where a part could not be read', () => {
    const text = textOf({ ...GOOD, score: { value: 100, partial: true } });
    expect(text).toContain('The score may be too high: a part could not be read.');
    expect(text).not.toContain('All good');
  });

  it('does not deny the notes that only this computer has, or that it could not read', () => {
    const none = { value: null, partial: false };
    for (const facts of [
      { ...GOOD, score: none },
      { ...GOOD, findings: [], score: { value: null, partial: true } },
    ]) {
      expect(textOf(facts)).toContain('No score, since ');
      expect(textOf(facts)).not.toContain('Claude finds no notes');
    }
  });

  it('keeps a command in one piece where the line has room for it', () => {
    const fix = `put the file back from git first, and after that run ${UPDATE} --restore docs/a.md.`;
    const lines = shownLines(textOf({ ...SOME, findings: [{ ...HOOK, fix }], problems: 1 }));
    expect(lines.some((line) => line.includes(`${UPDATE} --restore docs/a.md.`))).toBe(true);
    const narrow = shownLines(screen({ ...SOME, findings: [HOOK] })(plainTheme(40)));
    expect(narrow.some((line) => line.includes(UPDATE))).toBe(true);
  });
});

const HOSTILE: DoctorFinding = {
  ...GONE,
  file: NASTY,
  problem: NASTY,
  why: NASTY,
  fix: `run ${UPDATE} --restore ${NASTY}`,
};

checkHostile({
  check: screen({ ...SOME, folder: NASTY, findings: [HOSTILE], problems: 1, isVerbose: true }),
});

describe('takesDraft', () => {
  it.each([
    ['a problem in a memory file', GONE, true],
    ['a note', SIZE, false],
    ['a finding about the install', HOOK, false],
    ['a likely secret', { ...SCRIPT, id: 'MEM-26' }, false],
    ['a settings file', { ...SCRIPT, file: '.claude/settings.json' }, false],
  ])('answers for %s', (_, found, takes) => {
    expect(takesDraft(found)).toBe(takes);
  });
});

describe('check for a person', () => {
  const check = (dir: string, ...args: string[]): ReturnType<typeof runDoctor> =>
    runDoctor(dir, args, { brand: BRAND, programs: calmPrograms(), interactive: true });

  it('says that all is good after a setup', async () => {
    const { code, stdout } = await check(await installed());
    expect(code).toBe(0);
    expect(stdout).toContain('100 of 100');
    expect(stdout).toContain('All good. Nothing to do.');
    expect(stdout).not.toContain('Type in Claude Code');
  });

  it('names the drafting skill and exits 1 on an error, also with --verbose', async () => {
    const dir = await installed();
    appendFileSync(path.join(dir, 'CLAUDE.md'), '\n@docs/gone.md\n');
    const [short, long] = [await check(dir), await check(dir, '--verbose')];
    expect([short.code, long.code]).toEqual([1, 1]);
    expect(short.stdout).toContain('Type in Claude Code. It drafts the fixes, you decide.\n   /fix\n');
    expect(short.stdout).not.toContain('tokens in every session');
    expect(long.stdout).toContain('tokens in every session');
  });

  it('offers no drafts where only the notes were checked', async () => {
    const dir = realTemp();
    writeFiles(dir, { 'CLAUDE.md': '@gone.md\n' });
    const { stdout } = await check(dir);
    expect(stdout).toContain('is not set up here. Only your notes were checked.\n   Set it up:\n');
    expect(stdout).toContain('80 of 100');
    expect(stdout).not.toContain('Type in Claude Code');
  });

  it('prints for a script what it printed before, with --verbose or without', async () => {
    const dir = await installed();
    const setup = { brand: BRAND, programs: calmPrograms() };
    const [plain, verbose] = [await runDoctor(dir, [], setup), await runDoctor(dir, ['--verbose'], setup)];
    expect(plain.stdout).toContain(`${BRAND.displayName} check in ${dir}\n`);
    expect(verbose.stdout).toBe(plain.stdout);
  });
});
