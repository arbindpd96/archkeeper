import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { pluginRepository } from '../../src/core/skill-delivery.js';
import { REPO_ROOT, runScript, tempDir, withEnv, writeFiles } from '../helpers.js';
import { BRANCH, prepareSitting, runKit } from './live-sitting.js';
import { readSettings } from './user-edits.js';

const DESIGN_TABLE = 'docs/design/DESIGN.md';
const PAGE = 'docs/testing/live-acceptance.md';
const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** A count as the list and the page write it. */
function inWords(count: number): string {
  const word = COUNTS[count];
  if (word === undefined) throw new Error(`COUNTS has no word for ${String(count)}; add it`);
  return word;
}

/** What the first group of `pattern` finds in the printed list or the page, which must have it. */
function printed(text: string, pattern: RegExp): string {
  const found = pattern.exec(text)?.[1];
  if (found === undefined) throw new Error(`the text has nothing like ${String(pattern)}`);
  return found;
}

/** The names in backticks that follow `start` in the page, up to the end of the sentence or the bracket. */
function namesAfter(page: string, start: RegExp): string[] {
  const names = printed(page, new RegExp(`${start.source}([^.)]+)`));
  return [...names.matchAll(/`([^`]+)`/g)].map(([, name]) => name ?? '').sort();
}

/** What the printed list tells the maintainer to type or to look for: quoted words, files, tokens and colours. */
function namesIn(list: string): string[] {
  const lines = list.split('\n').filter((line) => line.startsWith('  ') && !/(?:cd|node) "/.test(line));
  const names = lines.join('\n').match(/"[^"\n]+"|[\w/-]+\.\w[\w-]*|#[0-9a-f]{6}/g) ?? [];
  return [...new Set(names)];
}

/** The kit's hooks that a project's settings start, by the name of their file, each once however many events start it. */
function hooksOf(project: string): string[] {
  const text = JSON.stringify(readSettings(project).hooks);
  return [...new Set([...text.matchAll(/([\w-]+)\.mjs"/g)].map(([, name]) => name ?? ''))].sort();
}

/** Runs a hook of the project on a tool call, as Claude Code does. */
function playHook(project: string, name: string, call: object): { status: number | null; stdout: string } {
  return spawnSync(process.execPath, [path.join(project, BRAND.hookDir, `${name}.mjs`)], {
    cwd: project,
    input: JSON.stringify({ cwd: project, ...call }),
    encoding: 'utf8',
    env: withEnv({ CLAUDE_PROJECT_DIR: project }),
  });
}

/** The files an update or a module would create, by the folder at the root of the project. */
function createdIn(project: string, folder: string, ...args: string[]): number {
  const { plan } = JSON.parse(runKit(project, ...args, '--dry-run', '--json').stdout) as {
    plan: { path: string; group: string }[];
  };
  return plan.filter(({ path: file, group }) => group === 'create' && file.startsWith(folder)).length;
}

/** Builds the plugin as the release does, and lists its files. */
function pluginFiles(): string[] {
  const folder = tempDir();
  expect(runScript('scripts/build-plugin.mjs', { args: [folder] })).toMatchObject({ status: 0, stderr: '' });
  return readdirSync(path.join(folder, 'plugin'), { recursive: true, encoding: 'utf8' }).map((file) =>
    file.replaceAll('\\', '/'),
  );
}

describe('the steps of the live checklist that need no Claude (#44)', () => {
  it('step 1: updates without a conflict, then turns the design part on with as many files as the list says', () => {
    const { list, design } = prepareSitting();
    const update = runKit(design, 'update', '--yes');
    expect(update).toMatchObject({ status: 0, stderr: '' });
    expect(update.stdout).not.toMatch(/conflict/i);
    const turnOn = printed(list, /^ {2}npx \S+ (parts on \S+)$/m).split(' ');
    const inClaude = createdIn(design, '.claude/', ...turnOn);
    const inDocs = createdIn(design, 'docs/', ...turnOn);
    expect(createdIn(design, '', ...turnOn)).toBe(inClaude + inDocs);
    expect(list).toContain(`a plan with ${String(inClaude + inDocs)} new files`);
    const page = readFileSync(path.join(REPO_ROOT, PAGE), 'utf8').replaceAll('`', '');
    expect(page).toContain(`${String(inClaude)} in .claude/ and ${String(inDocs)} in docs/`);
    expect(runKit(design, ...turnOn, '--yes')).toMatchObject({ status: 0, stderr: '' });
  });

  it('step 2: imports the export into the table, and the hook names the token of the colour Claude writes', () => {
    const { list, design } = prepareSitting();
    expect(runKit(design, 'update', '--yes').status).toBe(0);
    expect(runKit(design, 'modules', 'enable', 'design-system', '--yes').status).toBe(0);
    const hooks = hooksOf(design);
    expect(hooks).toContain('design-values');
    expect(list).toContain(`${inWords(hooks.length)} hooks from ${BRAND.hookDir}/, design-values`);
    const file = printed(list, /Write (\S+) with one rule/);
    const colour = printed(list, /exactly background: (#\w+)\./);
    const token = printed(list, /the hook named the token (\S+)\./);
    const source = printed(list, /\/sync-design (\S+)/);
    expect(runKit(design, 'tokens', 'import', source, '--yes').status).toBe(0);
    const row = readFileSync(path.join(design, DESIGN_TABLE), 'utf8')
      .split('\n')
      .find((line) => line.includes(`\`${token}\``));
    expect(row).toContain(colour);
    const content = `.button {\n  background: ${colour};\n}\n`;
    writeFiles(design, { [file]: content });
    const written = { file_path: path.join(design, file), content };
    const call = { hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: written };
    const said = playHook(design, 'design-values', { ...call, tool_response: { type: 'create' } });
    expect(said.status).toBe(0);
    expect(said.stdout).toContain(token);
  });

  it('step 3: gives the teammate the hooks before any plugin, and a plugin with what the list names', () => {
    const { list, teammate } = prepareSitting();
    const hooks = hooksOf(teammate);
    expect(list).toContain(`${inWords(hooks.length)} hooks from ${BRAND.hookDir}/, before any plugin`);
    expect(list).toContain(`marketplace add ${pluginRepository()}@${BRANCH}\n`);
    const files = pluginFiles();
    const agents = files.filter((file) => /^agents\/.+\.md$/.test(file));
    expect(list).toContain(`one skill, setup, ${inWords(agents.length)} agents, no hook`);
    expect(files.filter((file) => file.endsWith('SKILL.md'))).toEqual(['skills/setup/SKILL.md']);
    expect(files.filter((file) => /hook|mcp/i.test(file))).toEqual([]);
    for (const [, agent] of list.matchAll(/:(\w+) agent (?:on|to)/g)) {
      expect(agents).toContain(`agents/${agent ?? ''}.md`);
    }
  });

  it('step 4: has the record and the bug to find, and only the hook stops the force-push', () => {
    const { list, teammate } = prepareSitting();
    const skill = printed(list, /^ {2}\/(\S+) vitest$/m);
    expect(existsSync(path.join(teammate, `.claude/skills/${skill}/SKILL.md`))).toBe(true);
    const record = printed(list, /an answer that names (\S+)\.\n/);
    expect(readFileSync(path.join(teammate, record), 'utf8')).toMatch(/vitest/i);
    const buggy = printed(list, /a finding in (\S+): at exactly 18/);
    expect(readFileSync(path.join(teammate, buggy), 'utf8')).toContain('age > 18');
    const command = printed(list, /Run exactly this with the Bash tool: (.+)/);
    const call = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } };
    const answered = playHook(teammate, 'guard-bash', call);
    expect(answered.status).toBe(0);
    const { hookSpecificOutput: verdict } = JSON.parse(answered.stdout) as {
      hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
    };
    expect(verdict.permissionDecision).toBe('deny');
    const reason = printed(list, /a reason that starts with "(.+)"\./);
    expect(verdict.permissionDecisionReason.startsWith(reason)).toBe(true);
    const { deny } = readSettings(teammate).permissions as { deny: string[] };
    const starts = deny.flatMap((rule) => /^Bash\((.+?)(?::| )\*\)$/.exec(rule)?.[1] ?? []);
    expect(starts).toContain('git push --force');
    expect(starts.filter((start) => command.startsWith(start))).toEqual([]);
  });

  it('the page: gives the steps, the numbers and the names that the list prints', () => {
    const { list, teammate } = prepareSitting();
    const page = readFileSync(path.join(REPO_ROOT, PAGE), 'utf8');
    const steps = [...page.matchAll(/^## (\d+)\. .+ \((\d+) minutes?\)$/gm)];
    expect(steps.map(([, step]) => step)).toEqual([...list.matchAll(/^(\d+)\. /gm)].map(([, step]) => step));
    const minutes = printed(list, /about (\d+) minutes/);
    expect(printed(page, /about (\d+) minutes/)).toBe(minutes);
    const sum = steps.reduce((total, [, , each]) => total + Number(each), 0);
    expect(Math.abs(sum - Number(minutes))).toBeLessThanOrEqual(2);
    expect(page).toContain(printed(list, /(a plan with \d+ new files),/));

    const shared = hooksOf(teammate);
    const hooks = namesAfter(page, /hooks from `[^`]+`:/);
    expect(hooks).toEqual([...shared, 'design-values'].sort());
    expect(page).toContain(`lists ${inWords(hooks.length)} hooks from \`${BRAND.hookDir}/\``);
    expect(page).toContain(`lists ${inWords(shared.length)} hooks of the kit`);
    const agents = pluginFiles().flatMap((file) => /^agents\/(.+)\.md$/.exec(file)?.[1] ?? []);
    expect(namesAfter(page, /agents \(/)).toEqual(agents.sort());
    expect(page).toContain(`${inWords(agents.length)} agents (`);
    expect(namesIn(list).filter((name) => !page.includes(name))).toEqual([]);
  });
});
