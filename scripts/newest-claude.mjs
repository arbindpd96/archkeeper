#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addToSummary, exitWith } from './lib.mjs';
import { judge, lookAt } from './newest-claude-look.mjs';

const USAGE = `Usage: node scripts/newest-claude.mjs <the claude program>

Sets the built kit up in a made-up project, starts Claude Code there once without a sign-in, and compares what it
shows with scripts/claude-code-seen.json. Exits 1 when the kit's start hook did not run, when a field our hooks read
is gone, or when no tool of a matcher is offered. Anything else that is new is only printed.`;
const ROOT = path.resolve(import.meta.dirname, '..');
const CLI = path.join(ROOT, 'dist', 'cli.mjs');
const RECORDED = path.join(import.meta.dirname, 'claude-code-seen.json');
const REVIEW = 2;

/** A new project with one file, set up with every part of the kit. */
function prepareProject(work) {
  const project = path.join(work, 'project');
  mkdirSync(project);
  writeFileSync(path.join(project, 'package.json'), '{ "name": "made-up", "private": true }\n');
  try {
    execFileSync(process.execPath, [CLI, 'setup', '--yes', '--preset', 'full'], {
      cwd: project,
      stdio: 'pipe',
    });
  } catch (error) {
    // Exit 2 means: done, with something to read.
    if (error.status !== REVIEW) {
      throw new Error(`setup failed: ${String(error.stderr).trim()}`, { cause: error });
    }
  }
  return project;
}

const list = (items) => items.map((item) => `- ${item}\n`).join('');

function report({ version, init, tools, hooks }, { broken, different }) {
  const verdict =
    broken.length === 0 ? 'The kit’s start hook ran, and nothing we use is gone.' : list(broken);
  const news = different.length === 0 ? 'Nothing else changed.' : `Only to know:\n\n${list(different)}`;
  // Whoever moves to a newer version copies this into the recorded file.
  const seen = JSON.stringify({ version, init, tools, hooks }, null, 2);
  return `### Claude Code ${version ?? '(unknown)'} on ${process.platform}\n\n${verdict}\n\n${news}\n\n\`\`\`json\n${seen}\n\`\`\`\n`;
}

function main(program) {
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'newest-claude-')));
  try {
    const project = prepareProject(work);
    const home = path.join(work, 'home');
    mkdirSync(home);
    const seen = lookAt({ command: [program], project, work: home });
    const settings = JSON.parse(readFileSync(path.join(project, '.claude', 'settings.json'), 'utf8'));
    const judged = judge(seen, JSON.parse(readFileSync(RECORDED, 'utf8')), settings);
    const text = report(seen, judged);
    process.stdout.write(text);
    addToSummary(text);
    return judged.broken;
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

const [program, ...more] = process.argv.slice(2);
if (program === undefined || more.length > 0) exitWith(USAGE, 2);
if (process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  exitWith(
    "newest-claude: it starts the Claude Code of the day, so it runs on GitHub's own machines only.",
    2,
  );
}
for (const file of [program, CLI]) if (!existsSync(file)) exitWith(`newest-claude: ${file} is missing.`, 2);
try {
  const broken = main(path.resolve(program));
  if (broken.length > 0) exitWith(`newest-claude: ${broken.join('\n')}`, 1);
} catch (error) {
  exitWith(`newest-claude: ${error.message}`, 1);
}
