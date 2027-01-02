#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { contextRows, movedSinceCount } from '../benchmarks/numbers/context-counts.mjs';
import { alwaysOnContext, sessionStartChars } from './context-rules.mjs';
import { exitWith, reportTable } from './lib.mjs';
import { staleNumber } from './readme-numbers.mjs';

// The fixtures each preset is measured on; the largest result counts against the budget.
const FIXTURES = ['ts-app', 'py-app', 'mixed'];
const root = process.cwd();
const bin = path.join(root, 'dist', 'cli.mjs');
// The agents ship in the plugin only, so no init writes them; whoever adds the plugin loads their descriptions.
const AGENTS = path.join(root, 'scripts', 'plugin', 'agents');
const SESSION_START = path.join(root, 'dist', 'hooks', 'session-start.mjs');
const HEADER = [
  'Preset',
  'Always-on tokens',
  'Budget',
  'Largest on',
  'CLAUDE.md and imports',
  'Rules',
  'Skills',
  'Agents',
  'SessionStart cap',
  'SessionStart in a new project',
  'Tokens in a new project',
];

/** Reads a JSON file of the repository, or exits naming it. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  } catch (error) {
    return exitWith(`context-budget: cannot read ${file}: ${error.message}. Run it from the repo root.`, 1);
  }
}

// Each init's wall time in ms, in run order; the first run warms the disk and compile caches.
const initTimes = [];

/** Runs the built CLI's `init --yes` for a preset in a fresh copy of a fixture, exiting with its error on failure. */
function initCopy(work, preset, fixture) {
  const project = path.join(work, preset, fixture);
  cpSync(path.join(root, 'examples', fixture), project, { recursive: true });
  try {
    const start = performance.now();
    execFileSync(process.execPath, [bin, 'init', '--yes', '--preset', preset, '--cwd', project], {
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    initTimes.push(performance.now() - start);
  } catch (error) {
    exitWith(
      `context-budget: init --preset ${preset} failed on examples/${fixture}:\n${error.stderr ?? error.message}`,
      1,
    );
  }
  return project;
}

/** Measures one preset on every fixture and returns the largest measurement with its fixture, and what it is at first. */
function measurePreset(work, { name, defaults }) {
  const measured = FIXTURES.map((fixture) => {
    const project = initCopy(work, name, fixture);
    const inNewProject = alwaysOnContext(project, sessionStartChars(project, SESSION_START), AGENTS);
    return { fixture, inNewProject, ...alwaysOnContext(project, defaults.sessionStartCap, AGENTS) };
  });
  return measured.reduce((worst, next) => (next.tokens > worst.tokens ? next : worst));
}

/**
 * Says when the published numbers need a new count, and never fails, since a contributor cannot make one.
 * Claude Code counts about a third more than we do, so what we publish is its count.
 */
function countNotes(measured) {
  const moved = movedSinceCount([...contextRows(), ...measured]);
  return moved.map(
    (size) => `For the maintainer, before the next release: ${size}. benchmarks/README.md says how to count.`,
  );
}

/** Holds the slowest warm init, every run after the first, to `budgets.json` `warmInit.maxMs`. */
function checkInitTime(budget, problems) {
  const warm = initTimes.slice(1);
  const slowest = Math.round(Math.max(...warm));
  if (typeof budget !== 'number') problems.push('budgets.json has no warmInit.maxMs.');
  else if (slowest > budget) problems.push(`A warm init took ${slowest} ms, over its ${budget} ms.`);
  return `Warm init: slowest ${slowest} ms of ${warm.length} runs (budget ${budget} ms).`;
}

if (!existsSync(bin)) exitWith('context-budget: dist/cli.mjs is missing. Run npm run build first.', 1);
const allBudgets = readJson('budgets.json');
const budgets = allBudgets.alwaysOnContext ?? {};
const { presets } = readJson('modules/presets.json');
const work = mkdtempSync(path.join(tmpdir(), 'context-budget-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
const rows = [];
const measured = [];
const problems = [];
for (const preset of presets) {
  const worst = measurePreset(work, preset);
  const budget = budgets[preset.name];
  if (typeof budget !== 'number') problems.push(`budgets.json has no alwaysOnContext.${preset.name}.`);
  else if (worst.tokens > budget) {
    problems.push(
      `${preset.name} loads ${worst.tokens} tokens in every session on examples/${worst.fixture}, over its ${budget}.`,
    );
  }
  measured.push({ id: `tokens.${preset.name}`, value: worst.tokens });
  problems.push(...staleNumber(root, `Loaded into every session, \`${preset.name}\``, worst.tokens));
  if (worst.agents === 0) problems.push('scripts/plugin/agents has no agent with a description to count.');
  const { instructions, rules, skills, agents, sessionStart, inNewProject } = worst;
  const parts = [instructions, rules, skills, agents, sessionStart, inNewProject.sessionStart];
  const chars = parts.map((value) => `${value} chars`);
  const now = String(inNewProject.tokens);
  rows.push([preset.name, String(worst.tokens), String(budget), worst.fixture, ...chars, now]);
}
const footer = [checkInitTime(allBudgets.warmInit?.maxMs, problems), ...countNotes(measured)];
reportTable('Always-on context', HEADER, rows, footer.join('\n\n'));
if (problems.length > 0) {
  exitWith(
    `Context check failed (budgets.json, ADR-0017; raising a budget needs an ADR note):\n${problems.join('\n')}`,
    1,
  );
}
