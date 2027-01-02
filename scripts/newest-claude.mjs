#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addToSummary, exitWith } from './lib.mjs';
import { judge, lookPatiently } from './newest-claude-look.mjs';

const USAGE = `Usage: node scripts/newest-claude.mjs <the claude program> [<folder of a published kit>]

Sets the built kit up in a made-up project, starts Claude Code there without a sign-in, and compares what it shows with
scripts/claude-code-seen.json. Does the same with the published kit, when its package's folder is given. Exits 1 when
Claude Code skips a hook, when the kit's start hook did not run, when a field our hooks read is gone, or when no tool of
a matcher is offered. Anything else that is new is only printed.`;
const ROOT = path.resolve(import.meta.dirname, '..');
const RECORDED = path.join(import.meta.dirname, 'claude-code-seen.json');
const REVIEW = 2;

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const cliOf = (kit) => path.join(kit, 'dist', 'cli.mjs');
const list = (items) => items.map((item) => `- ${item}\n`).join('');

function say(text) {
  process.stdout.write(text);
  addToSummary(text);
}

/** Names the program before its first start, so that a start that fails still says what it was. */
function introduce(program) {
  const folder = path.dirname(program);
  const { name, version } = readJson(path.join(folder, 'package.json'));
  const lock = readJson(path.resolve(folder, '..', '..', '.package-lock.json'));
  const { integrity } = lock.packages[`node_modules/${name}`];
  const sum = createHash('sha256').update(readFileSync(program)).digest('hex');
  const sums = list([`Package, as npm lists it: ${integrity}`, `Program, SHA-256: ${sum}`]);
  say(`### ${name} ${version} on ${process.platform}\n\n${sums}\n`);
}

/** A new project with one file, set up with every part of the kit. */
function prepareProject(kit, work) {
  const project = path.join(work, 'project');
  mkdirSync(project);
  writeFileSync(path.join(project, 'package.json'), '{ "name": "made-up", "private": true }\n');
  try {
    // Kits up to 0.3 know only this name, and newer ones still take it.
    execFileSync(process.execPath, [cliOf(kit), 'init', '--yes', '--preset', 'full'], {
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

function report(label, { version, init, tools, hooks }, { broken, unsure, different }) {
  const bad = [...broken, ...unsure];
  const verdict = bad.length === 0 ? 'Nothing we use is gone.\n' : list(bad);
  const news = different.length === 0 ? 'Nothing else changed.\n' : `Only to know:\n\n${list(different)}`;
  // Whoever moves to a newer version copies this into the recorded file.
  const seen = JSON.stringify({ version, init, tools, hooks }, null, 2);
  const shown = version === undefined ? '' : `${news}\n\`\`\`json\n${seen}\n\`\`\`\n\n`;
  return `#### With ${label}\n\n${verdict}\n${shown}`;
}

function lookWith({ label, kit }, program) {
  // It stays there: the machine is thrown away, and on Windows a file that is still open would fail a good night.
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'newest-claude-')));
  const project = prepareProject(kit, work);
  const seen = lookPatiently({ command: [program], project, work });
  const settings = readJson(path.join(project, '.claude', 'settings.json'));
  const judged = judge(seen, readJson(RECORDED), settings);
  say(report(label, seen, judged));
  for (const text of judged.unsure) {
    process.stdout.write(`::warning title=The newest Claude Code::With ${label}: ${text}\n`);
  }
  return judged.broken.map((text) => `With ${label}: ${text}`);
}

function main(program, published) {
  introduce(program);
  const kits = [{ label: 'the kit of this commit', kit: ROOT }];
  if (published !== undefined) {
    const { version } = readJson(path.join(published, 'package.json'));
    kits.push({ label: `${version}, the kit on npm`, kit: published });
  }
  return kits.flatMap((one) => lookWith(one, program));
}

const [program, published, ...more] = process.argv.slice(2);
if (program === undefined || more.length > 0) exitWith(USAGE, 2);
if (process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  exitWith(
    "newest-claude: it starts the Claude Code of the day, so it runs on GitHub's own machines only.",
    2,
  );
}
for (const file of [program, ...[ROOT, published].filter(Boolean).map(cliOf)]) {
  if (!existsSync(file)) exitWith(`newest-claude: ${file} is missing.`, 2);
}
try {
  const broken = main(path.resolve(program), published && path.resolve(published));
  if (broken.length > 0) exitWith(`newest-claude: ${broken.join('\n')}`, 1);
} catch (error) {
  exitWith(`newest-claude: ${error.message}`, 1);
}
