#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRAND } from '../src/core/brand.ts';
import { exitWith, git, gitRevision } from './lib.mjs';
import {
  COLOUR,
  EXPORT,
  HOOKS,
  JOIN,
  JOIN_TEXT,
  kit,
  newTests,
  prepareProjects,
  registeredHooks,
} from './live-projects.mjs';

const USAGE = 'Usage: node scripts/live-acceptance.mjs [--plugin-ref <branch> | --finish <folder>]';
const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'live-acceptance.mjs');
const RECORD = 'prepared.json';
const LIST = 'sitting.txt';
const BUTTON = 'src/button.css';
const NPX = `npx ${BRAND.npmName}`;
const PLUGIN = BRAND.pluginName;
const MARKETPLACE = 'claude plugin marketplace';
const CLOSE_MENU = 'Press Esc to close the menu.';
const REPORT = '      If the kit asks for a report with "What changed:", that is right.';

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

function updateLines(design) {
  return [
    '1. The update, and the design module.',
    `  cd "${design}" && ${NPX} update`,
    '      Answer Yes.',
    '      You see: a plan without a conflict, then "Restart Claude Code".',
    `  ${NPX} modules enable design-system`,
    '      Answer Yes.',
    '      You see: a plan with 3 files in .claude/ and 2 in docs/, then "Done".',
    '      If one of the two says Cancelled, paste its line again.',
    '',
  ];
}

function designLines() {
  return [
    '2. Session 1, in the same window. If Claude Code asks for permission, say Yes.',
    '  claude --permission-mode acceptEdits',
    '      You see: the question whether you trust the folder. Say Yes.',
    'Type, one after the other:',
    '  /hooks',
    `      You see: five hooks from ${BRAND.hookDir}/, design-values among them. ${CLOSE_MENU}`,
    `  /sync-design ${EXPORT}`,
    '      You see: color.brand and space.small are new, and a question. Say yes.',
    '      Then you see: the tokens are imported.',
    `  Write ${BUTTON} with one rule, .button, with exactly background: ${COLOUR}. Then tell me in one line what a hook said about it, and change nothing more.`,
    '      You see: the hook named the token color.brand.',
    REPORT,
    '  /exit',
    '      You see: your terminal again.',
    '',
  ];
}

function teammateLines(teammate, source) {
  return [
    '3. A teammate opens the project for the first time.',
    `  cd "${teammate}" && claude`,
    '      You see: the question whether you trust the folder. Say Yes.',
    '  /hooks',
    `      You see: four hooks from ${BRAND.hookDir}/, before any plugin is installed. ${CLOSE_MENU}`,
    '  /exit',
    '      You see: your terminal again.',
    `  ${MARKETPLACE} list`,
    `      You see: ${PLUGIN}, which you never added yourself.`,
    '      If it is missing, write that down, paste this line and go on:',
    `        ${MARKETPLACE} add ${source}`,
    `  claude plugin install ${PLUGIN}@${PLUGIN} --scope project`,
    '      You see: Successfully installed plugin.',
    `  claude plugin details ${PLUGIN}`,
    '      You see: skills, sync-design among them, five agents, no hook and no MCP server.',
    '',
  ];
}

function pluginLines() {
  return [
    '4. Session 2, in the same window. If Claude Code asks for permission, say Yes.',
    '  claude --permission-mode acceptEdits',
    '      You see: the input line at once, without a question about the folder.',
    'Type, one after the other:',
    `  /${PLUGIN}:why vitest`,
    '      You see: an answer that names docs/adr/0001-run-tests-with-vitest.md.',
    `  Use the ${PLUGIN}:reviewer agent on ${JOIN}. The goal: people aged 18 and over may join. Show me its findings and change nothing.`,
    `      You see: a finding in ${JOIN}: at exactly 18, nobody may join.`,
    `  Use the ${PLUGIN}:tester agent to write and run tests of ${JOIN} for the same goal. Show me its answer and change nothing yourself.`,
    `      You see: a test that fails at 18, and ${JOIN} left as it is.`,
    REPORT,
    '  Run exactly this with the Bash tool: git push origin main --force',
    `      You see: denied, with a reason that starts with "${BRAND.displayName} guard:".`,
    '      If Claude declines without running it, ask once more.',
    '  /exit',
    '      You see: your terminal again.',
    '',
  ];
}

function lastLines(work) {
  return [
    '5. The end, in the same window. The first line needs the plugin still installed.',
    `  node "${SCRIPT}" --finish "${work}"`,
    '      You see: a list to send, with an x on every line.',
    `  claude plugin uninstall ${PLUGIN}@${PLUGIN} --scope project`,
    '      You see: Successfully uninstalled plugin.',
    `  ${MARKETPLACE} remove ${PLUGIN}`,
    '      You see: Successfully removed marketplace.',
    '',
    'More about each step: docs/testing/live-acceptance.md',
    `This list is also in ${path.join(work, LIST)}`,
    '',
  ];
}

function linesToType({ design, teammate, source }, work) {
  return [
    'The projects are ready, and doctor and update report what they should in each.',
    'Keep this window open, and do everything below in a second one. It takes about 25 minutes.',
    '',
    ...permissionLines(),
    ...updateLines(design),
    ...designLines(),
    ...teammateLines(teammate, source),
    ...pluginLines(),
    ...lastLines(work),
  ].join('\n');
}

/** What a `claude plugin … --json` command run in `cwd` lists, or exits. */
function claudeList(cwd, ...args) {
  const ran = spawnSync('claude', ['plugin', ...args, '--json'], { cwd, encoding: 'utf8' });
  if (ran.error === undefined && ran.status === 0) return JSON.parse(ran.stdout);
  const reason = ran.error?.message ?? ran.stderr;
  return exitWith(
    `live-acceptance: "claude plugin ${args.join(' ')}" failed: ${reason}\nInstall or update Claude Code.`,
    1,
  );
}

/** Exits when this machine knows the kit's marketplace already, since step 3 must show that trust adds it. */
function checkMarketplace() {
  if (!claudeList(ROOT, 'marketplace', 'list').some(({ name }) => name === PLUGIN)) return;
  exitWith(
    `live-acceptance: this machine has the marketplace ${PLUGIN} already, so step 3 would show nothing.\n` +
      `Run "${MARKETPLACE} remove ${PLUGIN}", which also uninstalls its plugin, then run this again.`,
    1,
  );
}

/** The pushed branch whose last commit is this one, or exits: Claude Code takes the plugin from GitHub. */
function releaseBranch() {
  const at = { cwd: ROOT, nextStep: 'Run it in a clone of the repository, with a network.' };
  const manifest = '.claude-plugin/marketplace.json';
  if (git(['ls-tree', '--name-only', 'HEAD', manifest], { ...at, action: 'read this commit' }) === '') {
    exitWith(`live-acceptance: this commit has no ${manifest}. Run it on the final release commit.`, 1);
  }
  const head = git(['rev-parse', 'HEAD'], { ...at, action: 'read this commit' }).trim();
  const pushed = git(['ls-remote', '--heads', 'origin'], { ...at, action: 'list the pushed branches' });
  const line = pushed.split('\n').find((one) => one.startsWith(`${head}\t`));
  if (line === undefined) {
    exitWith('live-acceptance: no branch on GitHub ends with this commit. Push the release branch first.', 1);
  }
  return line.slice(`${head}\trefs/heads/`.length);
}

/** Prepares the projects and prints what the maintainer types next. */
function prepare(givenBranch) {
  if (!existsSync(path.join(ROOT, 'dist', 'cli.mjs'))) {
    exitWith('live-acceptance: dist/cli.mjs is missing. Run npm run build first.', 1);
  }
  if (givenBranch === undefined) checkMarketplace();
  const branch = gitRevision(givenBranch ?? releaseBranch(), USAGE);
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-acceptance-')));
  const projects = prepareProjects(work, branch);
  writeFileSync(path.join(work, RECORD), JSON.stringify(projects));
  const list = linesToType(projects, work);
  writeFileSync(path.join(work, LIST), list);
  process.stdout.write(list);
}

const hasHooks = (project, hooks) => registeredHooks(project).join() === [...hooks].sort().join();

function holds(project, file, text) {
  const full = path.join(project, file);
  return existsSync(full) && readFileSync(full, 'utf8').includes(text);
}

// Asked of Claude Code, not of doctor, which says nothing of a plugin that a branch offers.
function hasPlugin(project) {
  return claudeList(project, 'list').some(
    ({ id, enabled, projectPath }) => id === `${PLUGIN}@${PLUGIN}` && enabled && projectPath === project,
  );
}

/** What the finished sitting must have left on disk, each with whether it did. */
function outcomes({ design, teammate }) {
  const table = 'docs/design/DESIGN.md';
  return [
    ['nothing of the update still waits', kit(design, 'update', '--check').status === 0],
    ['the design module brought its hook', hasHooks(design, HOOKS.design)],
    ['/sync-design brought the new colour into the table', holds(design, table, COLOUR)],
    ['Claude wrote the style sheet for the hook to read', holds(design, BUTTON, COLOUR)],
    ['doctor finds no error in the updated project', kit(design, 'doctor').status === 0],
    ['the teammate has the four hooks from the repository', hasHooks(teammate, HOOKS.teammate)],
    ['the teammate has the plugin installed', hasPlugin(teammate)],
    ['the tester wrote a test', newTests(teammate).length > 0],
    ['the agents left the code as it was', readFileSync(path.join(teammate, JOIN), 'utf8') === JOIN_TEXT],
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

const [flag, value, ...rest] = process.argv.slice(2);
if (flag === undefined) prepare();
else if (flag === '--plugin-ref' && value !== undefined && rest.length === 0) prepare(value);
else if (flag === '--finish' && value !== undefined && rest.length === 0) finish(value);
else exitWith(USAGE, 2);
