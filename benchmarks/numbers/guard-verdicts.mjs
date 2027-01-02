import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const AT_ONCE = 8;
const TIME_LIMIT_MS = 15_000;
const VERDICT_OF = { allow: 'passes', ask: 'asks', deny: 'refused' };
const SETTINGS_FILE = path.join('.claude', 'settings.json');

/** The version of a kit: a folder with the package's `package.json` and its built `dist/`. */
export function kitVersion(kit) {
  return JSON.parse(readFileSync(path.join(kit, 'package.json'), 'utf8')).version;
}

/**
 * Makes a throwaway project and sets it up with the kit's own `init --yes --preset medium`. Returns what `verdictsOf`
 * needs; the project goes when this process ends.
 */
export function kitProject(kit) {
  const work = mkdtempSync(path.join(tmpdir(), 'bench-numbers-'));
  process.on('exit', () => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
  const project = path.join(work, 'project');
  mkdirSync(project);
  writeFileSync(path.join(project, 'package.json'), '{ "name": "bench-numbers", "private": true }\n');
  const args = [path.join(kit, 'dist', 'cli.mjs'), 'init', '--yes', '--preset', 'medium', '--cwd', project];
  const run = spawnSync(process.execPath, args, { cwd: work, encoding: 'utf8' });
  if (run.status !== 0) {
    throw new Error(
      `init of the kit in ${kit} ended with ${run.status}: ${run.error?.message ?? run.stderr}`,
    );
  }
  return { hooksDir: path.join(kit, 'dist', 'hooks'), project };
}

/** The commands the project's fixed rules refuse, such as `rm -rf` for `Bash(rm -rf:*)`. */
export function fixedRulesOf(project) {
  const settings = JSON.parse(readFileSync(path.join(project, SETTINGS_FILE), 'utf8'));
  const rules = settings.permissions?.deny ?? [];
  return rules.flatMap((rule) => /^Bash\((.+):\*\)$/.exec(rule)?.[1] ?? []);
}

// What Claude Code looks past before it compares a command with a rule: variables set for it, and these wrappers.
const LOOKED_PAST =
  /^(?:(?:\w+=(?:"[^"]*"|'[^']*'|\S*)|!|if|elif|while|until|do|then|else|time|nohup|command|builtin|noglob|nice(?:\s+-n\s*\S+)?|stdbuf(?:\s+-\S+)+|timeout(?:\s+-\S+)*\s+\S+)\s+)+/;

/**
 * Our reading of https://code.claude.com/docs/en/permissions: a rule `Bash(x:*)` refuses a line when any command in it
 * starts with the whole words of `x`. Quotes are not read, so a quoted command counts as refused too.
 */
function meetsFixedRule(line, rules) {
  const parts = line.split(/[;|&\n(){}`]/).map((part) => part.trim().replace(LOOKED_PAST, ''));
  return rules.some((rule) => parts.some((part) => part === rule || part.startsWith(`${rule} `)));
}

/** Runs the guard once, as Claude Code does, and resolves to what it prints. */
function runGuard(line, { hooksDir, project, session }) {
  const home = session === undefined ? {} : { HOME: session.home, USERPROFILE: session.home };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(hooksDir, 'guard-bash.mjs')], {
      cwd: project,
      env: { ...process.env, ...home, CLAUDE_PROJECT_DIR: session?.project ?? project },
      timeout: TIME_LIMIT_MS,
    });
    const printed = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr']) {
      child[stream].setEncoding('utf8').on('data', (text) => {
        printed[stream] += text;
      });
    }
    child.on('error', reject);
    child.on('close', (status) => {
      if (status === 0) resolve(printed.stdout);
      else reject(new Error(`the guard ended with ${status} on ${JSON.stringify(line)}: ${printed.stderr}`));
    });
    const input = { tool_name: 'Bash', tool_input: { command: line }, cwd: session?.cwd };
    child.stdin.end(JSON.stringify(input));
  });
}

function verdictIn(printed, line) {
  if (printed.trim() === '') return 'passes';
  const verdict = VERDICT_OF[JSON.parse(printed).hookSpecificOutput?.permissionDecision];
  if (verdict === undefined) {
    throw new Error(`the guard gave no decision on ${JSON.stringify(line)}: ${printed}`);
  }
  return verdict;
}

/**
 * What a person meets on one command line: `passes`, `asks`, `refused`, or `fixedRule` where only one of the `rules`
 * of the settings refuses it. No line is run: the guard reads it as text. `session` names the folders of another
 * computer's session, which need not exist here.
 */
export async function lineVerdict(line, { rules, ...setup }) {
  const verdict = verdictIn(await runGuard(line, setup), line);
  return verdict !== 'refused' && meetsFixedRule(line, rules) ? 'fixedRule' : verdict;
}

/** Does some work for each item, a few at once, and returns the results in the order of the items. */
export async function forEachOf(items, work) {
  const results = Array.from({ length: items.length });
  const waiting = items.entries();
  const worker = async () => {
    for (const [index, item] of waiting) results[index] = await work(item, index);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

/** What the kit does with each command line, in the order given. */
export async function verdictsOf(lines, { hooksDir, project }) {
  const rules = fixedRulesOf(project);
  return forEachOf(lines, (line) => lineVerdict(line, { hooksDir, project, rules }));
}

/** Counts verdicts. `refused` holds every refused line, and `fixedRule` those of them that only a fixed rule refuses. */
export function countsOf(verdicts) {
  const count = (wanted) => verdicts.filter((verdict) => verdict === wanted).length;
  const fixedRule = count('fixedRule');
  return {
    total: verdicts.length,
    passes: count('passes'),
    asks: count('asks'),
    refused: count('refused') + fixedRule,
    fixedRule,
  };
}
