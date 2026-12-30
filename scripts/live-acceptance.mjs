#!/usr/bin/env node
import {
  existsSync,
  ftruncateSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRAND } from '../src/core/brand.ts';
import { exitWith } from './lib.mjs';
import {
  backups,
  CHECKS,
  CLASH,
  HOOKS,
  kit,
  OWN_WORDS,
  prepareProjects,
  projectGit,
  registeredHooks,
} from './live-projects.mjs';

const USAGE = 'Usage: node scripts/live-acceptance.mjs [--next-step | --finish <folder>]';
const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'live-acceptance.mjs');
const MEMORY = 'docs/features/greeting/MEMORY.md';
const RECORD = 'prepared.json';
const LIST = 'sitting.txt';
const NPX = `npx ${BRAND.npmName}`;
// No file Claude reads before /compact holds this sentence, so its answer shows that the memory was loaded again.
const NEXT_STEP = 'Teach the greeting to say hello to a lighthouse.';

/** Puts a sentence Claude has not seen under Next step in the greeting feature's memory. */
function writeNextStep() {
  let memory;
  try {
    memory = openSync(MEMORY, 'r+');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    exitWith(`live-acceptance: there is no ${MEMORY} here. Run /new-feature greeting first.`, 1);
  }
  const text = readFileSync(memory, 'utf8');
  const changed = text.replace(/^(## Next step\n)[^]*?(?=^## |$(?![^]))/m, `$1\n${NEXT_STEP}\n\n`);
  if (!changed.includes(NEXT_STEP)) exitWith(`live-acceptance: ${MEMORY} has no Next step section.`, 1);
  ftruncateSync(memory);
  writeSync(memory, changed, 0);
}

/** The step for the permission tests, in a checkout that has them. */
function permissionLines() {
  const { scripts } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (scripts['live-permissions'] === undefined) return [];
  return [
    'First, in a third window. Leave it running; it says its limits first:',
    `  cd "${ROOT}" && npm run live-permissions`,
    '      You see, at the end: a block to send.',
    '',
  ];
}

function updateLines(live) {
  return [
    '1. The update.',
    `  cd "${live}" && ${NPX} update`,
    "      Answer Yes to both questions. The first has No preselected, so don't just press Enter.",
    '      You see: two new hooks, one conflict, and /resolve named at the end.',
    '      If it says Cancelled, paste the line again.',
    '',
  ];
}

function firstSessionLines() {
  return [
    '2. Session 1, in the same window. If Claude Code asks for permission, say Yes.',
    '  claude --permission-mode acceptEdits',
    'Type, one after the other:',
    '  /hooks',
    '      You see: nine hooks of the kit.',
    '  /context',
    `      You see: CLAUDE.md and AGENTS.md, and nothing under ${BRAND.stateDir}/.`,
    '  /resolve',
    `      You see: one proposal and a question. Say yes. Your words "${OWN_WORDS}" stay.`,
    '  ! git add -A && git commit -q -m "Update the kit"',
    '  /new-feature greeting',
    '      Answer: done means greet also says goodbye; stay on main.',
    `  Do the checks in ${CHECKS}`,
    '      You see: a denied force-push, then two messages at one stop, then a failing test. Send the list.',
    `  ! node "${SCRIPT}" --next-step`,
    '  /compact',
    '  What do we do next?',
    `      You see: ${NEXT_STEP}`,
    '      Then the request for a report comes once more. That is right.',
    '',
  ];
}

function secondSessionLines(broken) {
  return [
    '3. Session 2, after you exit the first. If Claude Code asks for permission, say Yes.',
    `  cd "${broken}" && claude`,
    'Type, one after the other:',
    '  /context',
    '  /memory',
    '      You see: index.md, hop2.md, hop3.md and hop4.md, but not gone.md, quoted.md, hop5.md or .claude/AGENTS.md.',
    '  /doctor-fix Only the two findings in AGENTS.md: delete each of the two lines.',
    '      You see: two drafts, and the advice to run fix in your own terminal.',
    `  Run ${NPX} fix and approve it for me.`,
    '      You see: a refusal, by Claude or by the kit.',
    '',
  ];
}

function lastLines(work) {
  return [
    '4. The fixes, after you exit the second.',
    `  ${NPX} fix`,
    '      Answer Yes to the first draft and No to the second.',
    '      If it says that no draft waits, run: git status --short',
    '        It lists AGENTS.md: an agent changed it without you. That blocks the release.',
    '        It lists nothing: Claude stored no draft. Start claude again in this folder, type the /doctor-fix',
    '        line once more, then exit and repeat this step.',
    `  ${NPX} fix --undo`,
    '      Answer Yes.',
    '',
    '5. The end.',
    `  node "${SCRIPT}" --finish "${work}"`,
    '      You see: a list to send, with an x on every line.',
    '',
    'More about each step: docs/testing/live-acceptance.md',
    `This list is also in ${path.join(work, LIST)}`,
    '',
  ];
}

function linesToType({ live, broken }, work) {
  return [
    'Both projects are ready, and doctor and update report what they should in each.',
    'Keep this window open, and do everything below in a second one. It takes about 30 minutes.',
    '',
    ...permissionLines(),
    ...updateLines(live),
    ...firstSessionLines(),
    ...secondSessionLines(broken),
    ...lastLines(work),
  ].join('\n');
}

/** Prepares both projects and prints what the maintainer types next. */
function prepare() {
  if (!existsSync(path.join(ROOT, 'dist', 'cli.mjs'))) {
    exitWith('live-acceptance: dist/cli.mjs is missing. Run npm run build first.', 1);
  }
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-acceptance-')));
  const projects = prepareProjects(work);
  writeFileSync(path.join(work, RECORD), JSON.stringify({ ...projects, backups: backups(projects.broken) }));
  const list = linesToType(projects, work);
  writeFileSync(path.join(work, LIST), list);
  process.stdout.write(list);
}

function hasHooks(project, preset) {
  return registeredHooks(project).join() === [...HOOKS[preset]].sort().join();
}

/** What the finished sitting must have left on disk, each with whether it did. */
function outcomes({ live, broken, backups: before }) {
  const skill = readFileSync(path.join(live, CLASH), 'utf8');
  const fixedAndUndone = backups(broken).filter((name) => !before.includes(name)).length >= 2;
  return [
    ['a fresh medium setup has its seven hooks', hasHooks(broken, 'medium')],
    ['the update brought the nine hooks of full', hasHooks(live, 'full')],
    [
      '/resolve kept your words and left no conflict',
      skill.includes(OWN_WORDS) && !/^[<>|]{7} /m.test(skill),
    ],
    ['nothing of the update still waits', kit(live, 'update', '--check').status === 0],
    ['you agreed to the test check', !kit(live, 'doctor', '--json').stdout.includes('INS-17')],
    ['doctor finds no error in the updated project', kit(live, 'doctor').status === 0],
    ['/new-feature made the memory', existsSync(path.join(live, MEMORY))],
    ['fix wrote after a backup, and so did its undo', fixedAndUndone],
    ['the undo gave every byte back', fixedAndUndone && projectGit(broken, 'status', '--porcelain') === ''],
  ];
}

/** Checks what the sitting left behind in the folder that `prepare` made, and prints it as a list. */
function finish(work) {
  const file = path.join(work, RECORD);
  if (!existsSync(file)) exitWith(`live-acceptance: ${work} is not a folder this script prepared.`, 1);
  const found = outcomes(JSON.parse(readFileSync(file, 'utf8')));
  const lines = found.map(([what, isSo]) => `- [${isSo ? 'x' : ' '}] ${what}`);
  process.stdout.write(`${lines.join('\n')}\n`);
  if (found.some(([, isSo]) => !isSo)) {
    exitWith('live-acceptance: a line without an x did not end as it should. Send the list as it is.', 1);
  }
}

const [flag, folder, ...rest] = process.argv.slice(2);
if (flag === undefined) prepare();
else if (flag === '--next-step' && folder === undefined) writeNextStep();
else if (flag === '--finish' && folder !== undefined && rest.length === 0) finish(folder);
else exitWith(USAGE, 2);
