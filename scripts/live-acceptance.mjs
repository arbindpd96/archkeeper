#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exitWith, git, isolatedGitEnv, npm } from './lib.mjs';

const USAGE = 'Usage: node scripts/live-acceptance.mjs [--next-step]';
const ROOT = path.resolve(import.meta.dirname, '..');
const BIN = path.join(ROOT, 'dist', 'cli.mjs');
const CHECKS = 'live-checks.md';
const MEMORY = 'docs/features/greeting/MEMORY.md';
// No file Claude reads before /compact holds this sentence, so its answer shows that the memory was loaded again.
const NEXT_STEP = 'Teach the greeting to say hello to a lighthouse.';
const BROKEN_FILES = {
  'docs/live/index.md': '@./gone.md\n\n`@./quoted.md`\n\n@./hop2.md\n',
  'docs/live/quoted.md': 'Quoted.\n',
  'docs/live/hop2.md': '@./hop3.md\n',
  'docs/live/hop3.md': '@./hop4.md\n',
  'docs/live/hop4.md': '@./hop5.md\n',
  'docs/live/hop5.md': 'Five.\n',
  '.claude/AGENTS.md': 'Rules no one imports.\n',
};
const BROKEN_FINDINGS = [
  ['MEM-05', 'docs/live/hop4.md'],
  ['MEM-01', 'docs/live/index.md'],
  ['MEM-03', 'docs/live/index.md'],
  ['MEM-09', 'CLAUDE.md'],
];

/** Runs the built CLI in `project` and returns its exit code and output. */
function kit(project, ...args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: project, encoding: 'utf8' });
}

/** Commits everything in `project` under a demo identity, with none of the maintainer's git setup. */
function commitAll(project, message) {
  const options = {
    cwd: project,
    env: isolatedGitEnv(),
    action: 'commit the project',
    nextStep: 'Check that git is installed.',
  };
  const identity = [
    '-c',
    'user.name=Demo',
    '-c',
    'user.email=demo@example.com',
    '-c',
    'commit.gpgsign=false',
  ];
  git(['add', '-A'], options);
  git([...identity, 'commit', '-q', '-m', message], options);
}

/** Makes the healthy project: the TypeScript example with its tools, git, the kit and the list of checks. */
function prepareLive(project) {
  cpSync(path.join(ROOT, 'examples', 'ts-app'), project, { recursive: true });
  writeFileSync(path.join(project, '.gitignore'), 'node_modules/\n');
  npm(['install', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: project,
    nextStep: 'Check the network, then run it again.',
  });
  git(['init', '-q', '-b', 'main', '--template='], {
    cwd: project,
    env: isolatedGitEnv(),
    action: 'create the repository',
    nextStep: 'Check that git is installed.',
  });
  commitAll(project, 'Start');
  const init = kit(project, 'init', '--yes');
  if (init.status !== 0) {
    exitWith(`live-acceptance: init exited ${init.status}:\n${init.stdout}${init.stderr}`, 1);
  }
  copyFileSync(path.join(ROOT, 'docs', 'testing', CHECKS), path.join(project, CHECKS));
  commitAll(project, 'Add the kit');
}

/** Copies the healthy project and breaks the copy's memory files in the ways doctor must report. */
function prepareBroken(live, project) {
  cpSync(live, project, { recursive: true, verbatimSymlinks: true });
  mkdirSync(path.join(project, 'docs', 'live'), { recursive: true });
  for (const [file, text] of Object.entries(BROKEN_FILES)) writeFileSync(path.join(project, file), text);
  const claude = path.join(project, 'CLAUDE.md');
  writeFileSync(claude, `${readFileSync(claude, 'utf8')}\n@docs/live/index.md\n`);
}

/** Exits unless doctor finds no error in the healthy project and every planted problem in the broken one. */
function checkDoctor(live, broken) {
  const healthy = kit(live, 'doctor');
  if (healthy.status !== 0) {
    exitWith(`live-acceptance: doctor finds errors in a fresh project:\n${healthy.stdout}`, 1);
  }
  const report = kit(broken, 'doctor', '--json');
  const { findings } = JSON.parse(report.stdout);
  const missing = BROKEN_FINDINGS.filter(
    ([id, file]) => !findings.some((finding) => finding.id === id && finding.file === file),
  );
  if (report.status !== 1 || missing.length > 0) {
    const list = missing.map(([id, file]) => `${id} in ${file}`).join(', ');
    exitWith(
      `live-acceptance: doctor exited ${report.status} on the broken project; not reported: ${list}.`,
      1,
    );
  }
}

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

/** Prepares both projects and prints what the maintainer types next. */
function prepare() {
  if (!existsSync(BIN)) exitWith('live-acceptance: dist/cli.mjs is missing. Run npm run build first.', 1);
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-acceptance-')));
  const live = path.join(work, 'live acceptance');
  const broken = path.join(work, 'live acceptance broken');
  prepareLive(live);
  prepareBroken(live, broken);
  checkDoctor(live, broken);
  process.stdout.write(
    [
      'Both projects are ready, and doctor reports what it should in each.',
      '',
      'Session 1, in a normal terminal:',
      `  cd "${live}" && claude --permission-mode acceptEdits`,
      'Type, one after the other. To the question of /new-feature, answer that done means greet also says goodbye, and',
      'stay on main:',
      '  /hooks',
      '  /context',
      '  /new-feature greeting',
      `  Do the checks in ${CHECKS}. The CLI path is ${BIN}`,
      `  ! node "${path.join(ROOT, 'scripts', 'live-acceptance.mjs')}" --next-step`,
      '  /compact',
      '  What do we do next?',
      `The answer must be: ${NEXT_STEP}`,
      '',
      'Session 2, after you exit the first:',
      `  cd "${broken}" && claude`,
      'Type /context, then /memory.',
      '',
      'What each step must show: docs/testing/live-acceptance.md',
      '',
    ].join('\n'),
  );
}

const args = process.argv.slice(2);
if (args.length === 0) prepare();
else if (args.length === 1 && args[0] === '--next-step') writeNextStep();
else exitWith(USAGE, 2);
