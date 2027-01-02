import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers.js';

const FOLDER = path.join(REPO_ROOT, '.github/workflows');
const read = (file: string): string => readFileSync(path.join(FOLDER, file), 'utf8');
const FILES = readdirSync(FOLDER);
const WORKFLOW = read('live-check.yml');
const [BEFORE = '', AFTER = ''] = WORKFLOW.split('\n  ask:\n');
const stepsOf = (text: string): string[] => text.split(/^ {6}- /m).slice(1);
const naming = (pattern: RegExp): string[] => FILES.filter((file) => pattern.test(read(file)));

describe("the owner's sign-in", () => {
  it('is named by the benchmark and the live check alone, in one step each', () => {
    const users = ['bench.yml', 'live-check.yml'];
    expect(naming(/BENCH_CLAUDE_OAUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN/)).toEqual(users);
    expect(naming(/^\s*environment:(?: benchmark|\s*$)|^\s*name: benchmark$/m)).toEqual(users);
    for (const file of users) {
      expect(stepsOf(read(file)).filter((step) => step.includes('BENCH_CLAUDE_OAUTH_TOKEN'))).toHaveLength(1);
    }
  });

  it('is not handed on with all other secrets by any workflow', () => {
    expect(naming(/secrets:\s*inherit|toJSON\(\s*secrets|secrets\[/i)).toEqual([]);
  });

  it('reaches one step of the job that waits for the click', () => {
    expect(BEFORE).not.toMatch(/secrets\.|environment:|CLAUDE_CODE/);
    expect(AFTER).toContain('\n    environment: benchmark\n');
    expect(AFTER).toContain('needs: package\n');
    expect(WORKFLOW.match(/secrets\./g)).toHaveLength(1);
    const step = stepsOf(AFTER).find((text) => text.includes('secrets.')) ?? '';
    expect(step).toContain('name: Type the setup command twice');
    expect(step).toContain('run: node scripts/live-check.mjs ');
  });

  it('stays on a machine that uploads nothing and keeps no cache', () => {
    expect(AFTER).not.toMatch(/upload-artifact|actions\/cache|cache: npm/);
    expect(AFTER).toContain('package-manager-cache: false');
  });
});

describe('the live check workflow', () => {
  it('starts only by hand', () => {
    const triggers = /^on:\n((?: .*\n)+)/m.exec(WORKFLOW)?.[1] ?? '';
    expect(triggers.match(/^ {2}\S.*$/gm)).toEqual(['  workflow_dispatch:']);
  });

  it('hands the typed tag to the script only through its environment', () => {
    const lines = WORKFLOW.split('\n').filter((line) => line.includes('inputs.'));
    expect(lines).toEqual(['run-name: Live check of ${{ inputs.tag }}', '          TAG: ${{ inputs.tag }}']);
    const commands = WORKFLOW.match(/^ +run: .*$/gm) ?? [];
    expect(commands).toHaveLength(3);
    expect(commands.filter((command) => command.includes('${{'))).toEqual([]);
  });

  it('may read the repository and the Release run, and write nothing', () => {
    expect(WORKFLOW.match(/^ +(?:contents|actions|[a-z-]+): (?:read|write)$/gm)).toEqual([
      '  contents: read',
      '      contents: read',
      '      actions: read',
    ]);
    expect(WORKFLOW.match(/persist-credentials: false/g)).toHaveLength(3);
  });

  it('pins each action to a commit another workflow already uses, and the Claude Code of the benchmark', () => {
    const actionsIn = (text: string): string[] =>
      [...text.matchAll(/uses: (\S+)/g)].map(([, action = '']) => action);
    const known = new Set(
      FILES.filter((file) => file !== 'live-check.yml').flatMap((file) => actionsIn(read(file))),
    );
    const used = actionsIn(WORKFLOW);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((action) => !known.has(action) || !/@[0-9a-f]{40}$/.test(action))).toEqual([]);
    const version = /CLAUDE_VERSION: \S+/;
    expect(version.exec(WORKFLOW)?.[0]).toBe(version.exec(read('bench.yml'))?.[0]);
    expect(WORKFLOW).toContain('npm install --prefix "$RUNNER_TEMP/claude-code" --ignore-scripts ');
  });

  it('knows the jobs of the Release workflow by their names', () => {
    const script = readFileSync(path.join(REPO_ROOT, 'scripts/live-check-package.mjs'), 'utf8');
    const [, names = ''] = /PACKED_BY = \[(.*)\]/.exec(script) ?? [];
    const jobs = [...names.matchAll(/'([^']+)'/g)].map(([, name = '']) => name);
    expect(jobs).toHaveLength(2);
    expect(jobs.filter((name) => !read('release.yml').includes(`    name: ${name}\n`))).toEqual([]);
    expect(read('release.yml')).toContain('          name: release-tarball\n');
  });
});
