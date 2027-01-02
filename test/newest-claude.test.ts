import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { judge, lookAt, type Recorded, type Seen } from '../scripts/newest-claude-look.mjs';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const RECORDED = JSON.parse(read('scripts/claude-code-seen.json')) as Recorded;
const SETTINGS = {
  hooks: {
    SessionStart: [{ matcher: 'startup|resume|clear|compact' }],
    PreToolUse: [{ matcher: 'Bash' }, { matcher: 'Write|Edit|MultiEdit|NotebookEdit' }],
  },
};
const CONTEXT = JSON.stringify({ hookSpecificOutput: { additionalContext: 'made-up words' } });
const ours = { event: 'SessionStart', exitCode: 0, output: CONTEXT, stderr: '' };
const silent = { ...ours, output: '' };
const seen = (more: Partial<Seen> = {}): Seen => ({
  ...RECORDED,
  problem: undefined,
  answers: [silent, ours],
  ...more,
});
const without = (names: readonly string[], name: string): string[] => names.filter((one) => one !== name);

describe('what the newest Claude Code shows', () => {
  it('is fine when it is what was recorded', () => {
    expect(judge(seen(), RECORDED, SETTINGS)).toEqual({ broken: [], different: [] });
  });

  it.each([
    ['no init line', { version: undefined, problem: 'spawn ETIMEDOUT' }, 'no init line. spawn ETIMEDOUT'],
    ['no start hook at all', { answers: [] }, 'was not called'],
    ["another program's start hook alone", { answers: [silent] }, 'was not called'],
    [
      'a start hook that fails',
      { answers: [{ ...ours, exitCode: 127, stderr: 'node:\n  not found' }] },
      'ended with 127: node: not found',
    ],
    [
      'a field that we read and that is gone',
      { hooks: { SessionStart: without(RECORDED.hooks.SessionStart ?? [], 'source') } },
      'no longer gives the field source',
    ],
    [
      'no shell tool of our matcher',
      { tools: without(RECORDED.tools, 'Bash') },
      'no tool of the matcher Bash.',
    ],
  ])('is broken by %s', (_, more, message) => {
    const { broken } = judge(seen(more), RECORDED, SETTINGS);
    expect(broken).toHaveLength(1);
    expect(broken[0]).toContain(message);
  });

  it('only tells what is new, or gone without a use of ours', () => {
    const more = {
      version: '9.0.0',
      init: [...RECORDED.init, 'new_key'],
      tools: [...without(RECORDED.tools, 'WebFetch'), 'PowerShell'],
      hooks: { ...RECORDED.hooks, UserPromptSubmit: ['session_id'] },
    };
    const { broken, different } = judge(seen(more), RECORDED, SETTINGS);
    expect(broken).toEqual([]);
    expect(different).toEqual([
      `Version 9.0.0, recorded was ${RECORDED.version}`,
      'New keys in the init line: new_key',
      'New tools: PowerShell',
      'Gone tools: WebFetch',
      'Gone fields for UserPromptSubmit: transcript_path, cwd, prompt_id, permission_mode, hook_event_name, prompt',
    ]);
  });
});

/** Plays Claude Code: it calls the hooks of the personal settings as the real one does, prints its stream and ends with 1. */
const STAND_IN = `import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const say = (line) => console.log(JSON.stringify(line));
const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + '/settings.json', 'utf8'));
for (const [event, [{ hooks: [hook] }]] of Object.entries(settings.hooks)) {
  const input = JSON.stringify({ session_id: 's', hook_event_name: event, source: 'startup' });
  const { status, stdout } = spawnSync(hook.command, hook.args, { input, encoding: 'utf8' });
  say({ type: 'system', subtype: 'hook_response', hook_event: event, exit_code: status, output: stdout });
}
console.log('a line that is no JSON');
const shown = Object.keys(process.env).filter((name) => name.startsWith('GITHUB_') || name.startsWith('ANTHROPIC_'));
say({ type: 'system', subtype: 'init', claude_code_version: '9.0.0', tools: shown.concat(process.cwd()) });
process.exit(1);
`;

describe('one start', () => {
  it('reads the stream and the names of the fields, and gives the program nothing of the workflow', () => {
    const [project, work] = [tempDir(), tempDir()];
    writeFiles(project, { 'stand-in.mjs': STAND_IN });
    process.env.GITHUB_MADE_UP = 'x';
    const found = lookAt({ command: [process.execPath, path.join(project, 'stand-in.mjs')], project, work });
    delete process.env.GITHUB_MADE_UP;
    const answer = { exitCode: 0, output: '', stderr: '' };
    expect(found).toMatchObject({
      version: '9.0.0',
      init: ['type', 'subtype', 'claude_code_version', 'tools'],
      hooks: {
        SessionStart: ['session_id', 'hook_event_name', 'source'],
        UserPromptSubmit: ['session_id', 'hook_event_name', 'source'],
      },
      answers: [
        { event: 'SessionStart', ...answer },
        { event: 'UserPromptSubmit', ...answer },
      ],
    });
    expect(found.tools).toHaveLength(1);
  });

  it('says why when the program does not start', () => {
    const found = lookAt({ command: [path.join(tempDir(), 'nowhere')], project: tempDir(), work: tempDir() });
    expect(found.version).toBeUndefined();
    expect(judge(found, RECORDED, SETTINGS).broken[0]).toContain('ENOENT');
  });

  it("refuses to start anywhere but on GitHub's own machines", () => {
    const env = { ...process.env, RUNNER_ENVIRONMENT: '' };
    const script = path.join(REPO_ROOT, 'scripts/newest-claude.mjs');
    const { status, stderr } = spawnSync(process.execPath, [script, process.execPath], {
      env,
      encoding: 'utf8',
    });
    expect(status).toBe(2);
    expect(stderr).toContain("on GitHub's own machines only");
  });
});

describe('its workflow', () => {
  const workflow = read('.github/workflows/newest-claude.yml');

  it('starts only at night and by hand', () => {
    const [, triggers = ''] = /\non:\n((?: {2}.*\n)+)/.exec(workflow) ?? [];
    const names = [...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, name]) => name);
    expect(names).toEqual(['schedule', 'workflow_dispatch']);
  });

  it('may only read, holds no secret, keeps no cache and pins every action', () => {
    expect(workflow.match(/permissions:.*\n(?: +.*\n)*/g)).toEqual(['permissions:\n  contents: read\n']);
    expect(workflow).not.toMatch(/\bsecrets\b|\bgithub\W+token\b|ANTHROPIC_API_KEY/);
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain('package-manager-cache: false');
    const actions = [...workflow.matchAll(/uses: (\S+)/g)].map(([, action = '']) => action);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action).toMatch(/@[\da-f]{40}$/);
  });

  it('runs no install script of the program it fetches', () => {
    const installs = workflow.match(/npm (?:ci|install) .*/g) ?? [];
    expect(installs).toHaveLength(2);
    for (const install of installs) expect(install).toContain('--ignore-scripts');
  });
});
