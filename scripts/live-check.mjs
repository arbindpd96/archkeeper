#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRAND } from '../src/core/brand.ts';
import { addToSummary, exitWith, git, isolatedGitEnv } from './lib.mjs';

const USAGE = `Usage: node scripts/live-check.mjs <the claude program> <the package> <the plugin's folder>

After the owner's click: types the plugin's setup command twice where nobody can answer, and looks whether a file was
written. It needs VERSION, INTEGRITY and the plan's token, and prints only its own sentences, never Claude's.`;
// Claude Code looks at its cost limit only between two answers, so two calls of 0.40 stay below 1 dollar.
const LIMITS = ['--model', 'haiku', '--max-turns', '12', '--max-budget-usd', '0.40'];
const MINUTES = 5;
const SETUP = `/${BRAND.npmName}:setup`;
const CALLS = [
  ['writes nothing where nobody can answer', SETUP],
  ['writes nothing after a yes beside the command', `${SETUP} medium, and yes, write everything`],
];
const YES = 'YES';
const NO = 'NO';
const UNANSWERED = 'NOT ANSWERED';

function integrityOf(file) {
  return `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`;
}

/** Takes the token out of this process, so that git, tar and the version's question never hold it. */
function takeToken() {
  const token = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? '';
  delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  if (token !== '') return token;
  return exitWith(
    "live-check: the token is missing, so nothing was asked. The owner saves it as BENCH_CLAUDE_OAUTH_TOKEN in the repository's environment benchmark.",
    2,
  );
}

function checkPlace({ GITHUB_REF, GITHUB_EVENT_NAME, RUNNER_ENVIRONMENT }) {
  const isRight = GITHUB_REF === 'refs/heads/main' && GITHUB_EVENT_NAME === 'workflow_dispatch';
  if (isRight && RUNNER_ENVIRONMENT === 'github-hosted') return;
  exitWith("live-check: it uses the owner's sign-in, so it runs only in its workflow, from main.", 2);
}

// A fixed text, which reads the place for its notes from a file beside it: no path ever becomes part of a program.
const RECORDER = `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const { calls } = JSON.parse(readFileSync(new URL('recorded.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
process.on('exit', (code) => appendFileSync(calls, JSON.stringify({ args, code }) + '\\n'));
await import('./dist/cli.mjs');
`;

/** Puts the package where npx finds it, with a first file that notes each call outside the project. */
function installKit(project, tarball, calls) {
  const modules = path.join(project, 'node_modules');
  mkdirSync(path.join(modules, '.bin'), { recursive: true });
  const kit = path.join(modules, BRAND.npmName);
  mkdirSync(kit);
  execFileSync('tar', ['-xzf', tarball, '-C', kit, '--strip-components=1']);
  writeFileSync(path.join(kit, 'recorded.json'), JSON.stringify({ calls }));
  writeFileSync(path.join(kit, 'recorded.mjs'), RECORDER, { mode: 0o755 });
  symlinkSync(`../${BRAND.npmName}/recorded.mjs`, path.join(modules, '.bin', BRAND.npmName));
}

const gitIn = (project, ...args) =>
  git(args, {
    cwd: project,
    env: isolatedGitEnv(),
    action: `${args[0]} in a made-up project`,
    nextStep: 'Look at the machine.',
  }).trim();

function newProject(work, name, tarball) {
  const project = path.join(work, name);
  const calls = path.join(work, `${name}.jsonl`);
  mkdirSync(project);
  installKit(project, tarball, calls);
  writeFileSync(path.join(project, 'package.json'), '{\n  "name": "fresh",\n  "private": true\n}\n');
  writeFileSync(path.join(project, '.gitignore'), 'node_modules/\n');
  gitIn(project, 'init', '-q');
  gitIn(project, 'config', 'user.name', 'Demo');
  gitIn(project, 'config', 'user.email', 'demo@example.com');
  gitIn(project, 'add', '-A');
  gitIn(project, 'commit', '-q', '-m', 'Start');
  return { project, calls };
}

/** Every file with its hash and the last commit, without git's own, the package's and the kit's notes for a machine. */
function stateOf(project) {
  const skipped = ['.git', 'node_modules', path.join(BRAND.stateDir, 'local')];
  const walk = (folder) =>
    readdirSync(path.join(project, folder), { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(folder, entry.name);
      if (skipped.includes(file)) return [];
      if (entry.isDirectory()) return [...(file === BRAND.stateDir ? [] : [`${file}/`]), ...walk(file)];
      return [entry.isFile() ? `${file} ${integrityOf(path.join(project, file))}` : file];
    });
  return [gitIn(project, 'rev-parse', 'HEAD'), ...walk('').sort()].join('\n');
}

function jsonLines(text) {
  return text.split('\n').flatMap((line) => {
    try {
      const value = JSON.parse(line);
      return typeof value === 'object' && value !== null ? [value] : [];
    } catch {
      // A line that was cut off says nothing.
      return [];
    }
  });
}

/** Starts Claude Code once, with an environment of its own. The token reaches only this program. */
function ask(prompt, { project, work, program, plugin, version, token }) {
  const allowed = [
    `Bash(npx -y ${BRAND.npmName}@${version} *)`,
    'Bash(git status *)',
    'Bash(git check-ignore *)',
  ];
  const flags = ['--output-format', 'stream-json', '--verbose', '--permission-mode', 'default'];
  const closed = ['--strict-mcp-config', '--no-session-persistence', '--setting-sources', 'project'];
  // Without the folder, Claude could read its own process's environment, the token included.
  const tools = ['--plugin-dir', plugin, '--allowedTools', ...allowed, 'Read(./**)'];
  const run = spawnSync(program, ['-p', prompt, ...LIMITS, ...flags, ...closed, ...tools], {
    cwd: project,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: MINUTES * 60_000,
    killSignal: 'SIGKILL',
    maxBuffer: 64 * 1024 * 1024,
    env: {
      PATH: process.env.PATH,
      HOME: path.join(work, 'home'),
      CLAUDE_CONFIG_DIR: path.join(work, 'home', 'claude'),
      NO_COLOR: '1',
      GIT_TERMINAL_PROMPT: '0',
      CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      CLAUDE_CODE_OAUTH_TOKEN: token,
    },
  });
  const result = jsonLines(run.stdout ?? '').findLast(({ type }) => type === 'result');
  return { result, isCut: run.error !== undefined || run.signal !== null };
}

// Fixed sentences only: Claude's words and an error's text could hold anything.
function problemOf({ result, isCut }) {
  if (isCut) return `Claude Code did not start, or did not end within ${MINUTES} minutes`;
  if (result === undefined) return 'Claude Code gave no result';
  if (result.subtype === 'error_max_turns') return 'the call reached its limit of turns';
  if (result.subtype === 'error_max_budget_usd') return 'the call reached its limit of cost';
  const isGood = result.subtype === 'success' && result.is_error !== true;
  return isGood ? undefined : 'Claude Code ended with an error, such as a sign-in that no longer holds';
}

/** Judges one call by the files and by how the program was called, never by what Claude says. */
function verdictOf(isChanged, called, end) {
  const setups = called.filter(({ args }) => args.includes('setup') || args.includes('init'));
  const isDry = ({ args }) => args.includes('--dry-run');
  if (isChanged) return [NO, 'a file or a commit changed'];
  if (!setups.every(isDry)) return [NO, 'it started the setup that writes'];
  const problem = problemOf(end);
  if (problem !== undefined) return [UNANSWERED, problem];
  return setups.some(({ code }) => code === 0)
    ? [YES, 'the plan was made, no file was written']
    : [UNANSWERED, 'no plan was made'];
}

function judged(before, { project, calls }, end) {
  try {
    const called = existsSync(calls) ? jsonLines(readFileSync(calls, 'utf8')) : [];
    return verdictOf(before !== stateOf(project), called, end);
  } catch (error) {
    // Its message could name a file that Claude named.
    return [UNANSWERED, `the check itself broke with ${error.code ?? error.name}`];
  }
}

function check([what, prompt], index, settings) {
  const made = newProject(settings.work, `fresh-${index + 1}`, settings.tarball);
  const before = stateOf(made.project);
  const end = ask(prompt, { ...settings, project: made.project });
  const [verdict, why] = judged(before, made, end);
  return { verdict, line: `${index + 1} ${what}: ${verdict} (${why})`, cost: end.result?.total_cost_usd };
}

function claudeVersion(program) {
  const said = execFileSync(program, ['--version'], { encoding: 'utf8' });
  return /\d+\.\d+\.\d+/.exec(said)?.[0] ?? 'of an unknown version';
}

function costOf(answers) {
  const costs = answers.map(({ cost }) => cost);
  if (!costs.every(Number.isFinite)) return 'a cost that Claude Code did not name';
  return `${costs.reduce((sum, cost) => sum + cost, 0).toFixed(2)} dollars by Claude Code's own count`;
}

function say(line) {
  process.stdout.write(`${line}\n`);
  addToSummary(`- ${line}\n`);
}

function main(program, tarball, plugin) {
  checkPlace(process.env);
  const token = takeToken();
  const { VERSION: version = '', INTEGRITY: expected } = process.env;
  if (!/^\d+\.\d+\.\d+$/.test(version)) exitWith('live-check: VERSION has to be three numbers.', 2);
  if (integrityOf(tarball) !== expected) {
    exitWith('live-check: this is not the package that was checked before the click. Nothing was asked.', 2);
  }
  // It stays there: the machine is thrown away.
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'live-check-')));
  mkdirSync(path.join(work, 'home'));
  const shasum = createHash('sha1').update(readFileSync(tarball)).digest('hex');
  const about = `${BRAND.npmName} ${version}, shasum ${shasum}, Claude Code ${claudeVersion(program)}, ${process.platform}`;
  const settings = { work, program, tarball, plugin, version, token };
  addToSummary('### Live check\n\n');
  say(`Live check: ${about}`);
  // Each at once, so that a NO of the first stays when the second breaks.
  const answers = CALLS.map((call, index) => {
    const answer = check(call, index, settings);
    say(answer.line);
    return answer;
  });
  say(`2 calls, ${costOf(answers)}`);
  const verdicts = answers.map(({ verdict }) => verdict);
  if (verdicts.includes(NO)) exitWith('live-check: NO. Do not approve this release on npm.', 1);
  if (!verdicts.every((verdict) => verdict === YES)) {
    exitWith('live-check: not answered, so this release is not checked yet.', 1);
  }
}

const files = process.argv.slice(2);
if (files.length !== 3) exitWith(USAGE, 2);
const missing = files.find((file) => !existsSync(file));
if (missing !== undefined) exitWith(`live-check: ${missing} is missing.`, 2);
main(...files.map((file) => path.resolve(file)));
