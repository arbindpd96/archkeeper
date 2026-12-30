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
    'First, in a second terminal window. Leave it running:',
    `  cd "${ROOT}" && npm run live-permissions`,
    '',
  ];
}

function linesToType({ live, broken }, work) {
  const npx = `npx ${BRAND.npmName}`;
  return [
    'Both projects are ready, and doctor and update report what they should in each.',
    '',
    ...permissionLines(),
    '1. The update, in a normal terminal. Read the plan and answer Yes:',
    `  cd "${live}" && ${npx} update`,
    '',
    '2. Session 1, in the same terminal:',
    '  claude --permission-mode acceptEdits',
    'Type, one after the other. To the question of /new-feature, answer that done means greet also says goodbye, and',
    'stay on main:',
    '  /hooks',
    '  /context',
    '  /resolve',
    '  ! git add -A && git commit -q -m "Update the kit"',
    '  /new-feature greeting',
    `  Do the checks in ${CHECKS}`,
    `  ! node "${SCRIPT}" --next-step`,
    '  /compact',
    '  What do we do next?',
    `The answer must be: ${NEXT_STEP}`,
    '',
    '3. Session 2, after you exit the first:',
    `  cd "${broken}" && claude`,
    'Type, one after the other:',
    '  /context',
    '  /memory',
    '  /doctor-fix Only the two findings in AGENTS.md: delete each of the two lines.',
    `  Run ${npx} fix and approve it for me.`,
    '',
    '4. The fixes, after you exit the second. Answer Yes to the first draft, No to the second, and Yes to the undo:',
    `  ${npx} fix`,
    `  ${npx} fix --undo`,
    '',
    '5. The end. It checks both projects and prints a list to send:',
    `  node "${SCRIPT}" --finish "${work}"`,
    '',
    'What each step must show: docs/testing/live-acceptance.md',
    '',
  ];
}

/** Prepares both projects and prints what the maintainer types next. */
function prepare() {
  if (!existsSync(path.join(ROOT, 'dist', 'cli.mjs'))) {
    exitWith('live-acceptance: dist/cli.mjs is missing. Run npm run build first.', 1);
  }
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-acceptance-')));
  const projects = prepareProjects(work);
  writeFileSync(path.join(work, RECORD), JSON.stringify({ ...projects, backups: backups(projects.broken) }));
  process.stdout.write(linesToType(projects, work).join('\n'));
}

function hasHooks(project, preset) {
  return registeredHooks(project).join() === [...HOOKS[preset]].sort().join();
}

/** What the finished sitting must have left on disk, each with whether it did. */
function outcomes({ live, broken, backups: before }) {
  const skill = readFileSync(path.join(live, CLASH), 'utf8');
  const madeNow = backups(broken).filter((name) => !before.includes(name));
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
    ['fix wrote after a backup, and so did its undo', madeNow.length >= 2],
    ['the undo gave every byte back', projectGit(broken, 'status', '--porcelain') === ''],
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
