import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { commitFiles, git, REPO_ROOT, type RunResult, runScript, tempDir, tempRepo } from './helpers.js';

const WORKFLOW = readFileSync(path.join(REPO_ROOT, '.github/workflows/plugin.yml'), 'utf8');
const SKILL = { 'plugin/skills/why/SKILL.md': '# Why, changed\n' };

const packageAt = (version: string): Record<string, string> => ({
  'package.json': `${JSON.stringify({ version })}\n`,
});

/** Runs the check on one commit after a main at 0.3.0 that serves a plugin; `output` is what it told the job. */
function check(files: Record<string, string>, message: string): RunResult & { output: string } {
  const repo = tempRepo({
    ...packageAt('0.3.0'),
    'plugin/skills/why/SKILL.md': '# Why\n',
    '.claude-plugin/marketplace.json': '{}\n',
  });
  const head = commitFiles(repo, files, { message });
  const output = path.join(tempDir(), 'output');
  const result = runScript('scripts/check-plugin-changes.mjs', {
    args: ['main~1', head],
    cwd: repo,
    env: { GITHUB_OUTPUT: output },
  });
  return { ...result, output: existsSync(output) ? readFileSync(output, 'utf8') : '' };
}

describe('check-plugin-changes (ADR-0016)', () => {
  it('passes a release that changes the plugin, and tells the job to compare it with the build', () => {
    const result = check({ ...packageAt('0.4.0'), ...SKILL }, 'chore(release): v0.4.0');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.output).toBe('release=true\n');
  });

  it('passes any other change that leaves the plugin alone, and asks for no comparison', () => {
    const result = check({ 'modules/base/files/agents.md': '# Rules\n' }, 'feat(modules): rules');
    expect(result.status).toBe(0);
    expect(result.output).toBe('release=false\n');
  });

  it('passes a prerelease that leaves the plugin alone, and asks for no comparison', () => {
    const result = check(packageAt('0.4.0-rc.0'), 'chore(release): v0.4.0-rc.0');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.output).toBe('release=false\n');
  });

  it.each<[string, Record<string, string>, string]>([
    ['a prerelease', { ...packageAt('0.4.0-rc.0'), ...SKILL }, 'chore(release): v0.4.0-rc.0'],
    ['a feature', SKILL, 'feat: change a skill'],
    ['the marketplace file alone', { '.claude-plugin/marketplace.json': '[]\n' }, 'fix: marketplace'],
    ['a release title without a new version', SKILL, 'chore(release): v0.3.0'],
    ['a new version without the release commit', { ...packageAt('0.4.0'), ...SKILL }, 'feat: version'],
    ['the release commit of another version', { ...packageAt('0.4.0'), ...SKILL }, 'chore(release): v0.5.0'],
  ])('fails %s that changes the plugin, naming the file', (_name, files, message) => {
    const result = check(files, message);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('only the pull request of a final release may change the plugin');
    expect(result.stderr).toContain(Object.keys(files).at(-1) ?? 'no file');
    expect(result.output).toBe('');
  });

  it('fails a pull request that deletes a file of the plugin', () => {
    const repo = tempRepo({ ...packageAt('0.3.0'), ...SKILL });
    git(repo, 'rm', '-q', 'plugin/skills/why/SKILL.md');
    git(repo, 'commit', '-q', '-m', 'chore: tidy');
    const result = runScript('scripts/check-plugin-changes.mjs', { args: ['main~1', 'main'], cwd: repo });
    expect(result.status).toBe(1);
  });

  it('leaves out what main changed after the branch left it', () => {
    const repo = tempRepo({ ...packageAt('0.3.0'), ...SKILL });
    git(repo, 'switch', '-q', '-c', 'feat');
    commitFiles(repo, { 'a.txt': 'a\n' }, { message: 'feat: a' });
    git(repo, 'switch', '-q', 'main');
    const release = { ...packageAt('0.4.0'), 'plugin/skills/why/SKILL.md': '# Released\n' };
    commitFiles(repo, release, { message: 'chore(release): v0.4.0' });
    const result = runScript('scripts/check-plugin-changes.mjs', { args: ['main', 'feat'], cwd: repo });
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('no final release');
  });

  it.each(['chore: release v0.4.0', 'chore(release): v0.5.0', 'chore(release): v0.4.0 (#12)'])(
    'fails a new final version whose commit is named %j, though it leaves the plugin alone',
    (message) => {
      const result = check(packageAt('0.4.0'), message);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('none of its commits is chore(release): v0.4.0');
      expect(result.output).toBe('');
    },
  );

  it('takes a branch that merged a released main for no release', () => {
    const repo = tempRepo(packageAt('0.3.0'));
    git(repo, 'switch', '-q', '-c', 'feat');
    commitFiles(repo, { 'a.txt': 'a\n' }, { message: 'feat: a' });
    git(repo, 'switch', '-q', 'main');
    commitFiles(repo, packageAt('0.4.0'), { message: 'chore(release): v0.4.0' });
    git(repo, 'switch', '-q', 'feat');
    git(repo, 'merge', '-q', '--no-edit', 'main');
    const result = runScript('scripts/check-plugin-changes.mjs', { args: ['main', 'feat'], cwd: repo });
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('no final release');
  });

  it('refuses an option in place of a commit', () => {
    const result = runScript('scripts/check-plugin-changes.mjs', { args: ['--output=x', 'main'] });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Usage: node scripts/check-plugin-changes.mjs <base> <head>');
  });
});

describe('the plugin workflow', () => {
  it('runs on every pull request with a read-only token, and pins Claude Code to one version', () => {
    expect(WORKFLOW).toContain('\non:\n  pull_request:\n\npermissions:\n  contents: read\n');
    expect(WORKFLOW).not.toContain('secrets.');
    expect(WORKFLOW).toMatch(/CLAUDE_CODE: '@anthropic-ai\/claude-code-linux-x64@\d+\.\d+\.\d+'\n/);
  });

  it('compares the committed plugin only in a release, and fails when Claude Code refuses the build', () => {
    const steps = WORKFLOW.split(/^ {6}- /mu);
    const stepWith = (text: string): string => steps.find((step) => step.includes(text)) ?? '';
    expect(stepWith('build-plugin.mjs --check')).toContain("if: steps.changes.outputs.release == 'true'");
    expect(stepWith('plugin validate --strict "$RUNNER_TEMP')).not.toContain('continue-on-error');
    expect(steps.filter((step) => step.includes('continue-on-error'))).toEqual([stepWith('id: claude\n')]);
  });

  it('runs the directory check in every build, strictly as soon as the icon is there', () => {
    const step = WORKFLOW.split(/^ {6}- /mu).find((one) => one.includes('--profile directory\n')) ?? '';
    const [strict = '', loose = ''] = step.split('          else\n');
    expect(strict).toContain('if [ -f scripts/plugin/icon.png ]; then\n');
    expect(strict).toContain('--profile directory --strict\n');
    expect(loose).toContain('plugin" --profile directory\n');
  });

  it('fails a release that Claude Code did not validate, and only warns about any other change', () => {
    const unvalidated = WORKFLOW.split(/^ {6}- /mu).filter((step) =>
      step.includes("if: steps.claude.outcome != 'success'"),
    );
    expect(unvalidated).toHaveLength(2);
    const [warning, failure] = unvalidated;
    expect(warning).toContain("if: steps.claude.outcome != 'success'\n");
    expect(warning).not.toContain('exit 1');
    expect(failure).toContain(
      "if: steps.claude.outcome != 'success' && steps.changes.outputs.release == 'true'\n",
    );
    expect(failure).toContain('          exit 1\n');
  });

  it('puts no expression inside a run script, where its value would be read as code', () => {
    const scripts = WORKFLOW.match(/^( *)(?:- )?run: .*(?:\n(?:\1 {2,}.*)?)*/gm) ?? [];
    expect(scripts.length).toBeGreaterThan(5);
    expect(scripts.filter((script) => script.includes('${{'))).toEqual([]);
  });
});
