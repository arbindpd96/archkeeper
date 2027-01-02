import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { judge, lookAt, lookPatiently, type Recorded, type Seen } from '../scripts/newest-claude-look.mjs';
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
  problem: '',
  signIn: 'none',
  answers: [silent, ours],
  skipped: [],
  namesSkipped: true,
  ...more,
});
const NO_START = { version: undefined, problem: 'spawn ETIMEDOUT' };
const without = (names: readonly string[], name: string): string[] => names.filter((one) => one !== name);

describe('what the newest Claude Code shows', () => {
  it('is fine when it is what was recorded', () => {
    expect(judge(seen(), RECORDED, SETTINGS)).toEqual({ broken: [], unsure: [], different: [] });
  });

  it.each([
    ['no start beside the kit alone', { ...NO_START, startsAlone: true }, 'not beside the kit: 3 starts'],
    ['a hook that it skips', { skipped: ['hooks.Stop: Unknown hook event'] }, 'kit: hooks.Stop: Unknown'],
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
    ['somebody who is signed in', { signIn: 'ANTHROPIC_API_KEY' }, 'Somebody was signed in'],
  ])('is broken by %s', (_, more, message) => {
    const { broken, unsure } = judge(seen(more), RECORDED, SETTINGS);
    expect(broken).toHaveLength(1);
    expect(broken[0]).toContain(message);
    expect(unsure).toEqual([]);
  });

  it.each([
    ['it starts nowhere', { ...NO_START, startsAlone: false }, 'Not looked at'],
    ['it no longer names what it skips', { namesSkipped: false }, 'would go unseen'],
  ])('is unsure and not broken when %s', (_, more, message) => {
    const { broken, unsure } = judge(seen(more), RECORDED, SETTINGS);
    expect(broken).toEqual([]);
    expect(unsure).toHaveLength(1);
    expect(unsure[0]).toContain(message);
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

/**
 * Plays Claude Code: it calls the hooks of the personal settings, writes the debug file, prints its stream and ends with 1.
 * Its argument says how many starts fail first, or that those `beside-the-kit` or `always` fail.
 */
const STAND_IN = `import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const starts = path.join(import.meta.dirname, 'starts');
appendFileSync(starts, '.');
const dies = process.argv[2];
const isEmpty = !existsSync('package.json');
if (dies === 'always' || (dies === 'beside-the-kit' && !isEmpty) || readFileSync(starts, 'utf8').length <= Number(dies)) {
  console.error('gone');
  process.exit(3);
}
const say = (line) => console.log(JSON.stringify(line));
const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + '/settings.json', 'utf8'));
for (const [event, [{ hooks: [hook] }]] of Object.entries(settings.hooks)) {
  const input = JSON.stringify({ session_id: 's', hook_event_name: event, source: 'startup' });
  const { status, stdout } = spawnSync(hook.command, hook.args, { input, encoding: 'utf8' });
  say({ type: 'system', subtype: 'hook_response', hook_event: event, exit_code: status, output: stdout });
}
const local = path.resolve('.claude/settings.local.json');
const skipped = Object.keys(JSON.parse(readFileSync(local, 'utf8')).hooks);
const lines = [local, path.resolve('.claude/settings.json'), process.env.CLAUDE_CONFIG_DIR + '/settings.json']
  .map((file) => '[DEBUG] Invalid setting skipped without dialog: ' + file + ': hooks.' + skipped + ': Unknown hook event');
writeFileSync(process.argv[process.argv.indexOf('--debug-file') + 1], ['started', ...lines].join('\\n'));
console.log('a line that is no JSON');
const shown = Object.keys(process.env).filter((name) => name.startsWith('GITHUB_') || name.startsWith('ANTHROPIC_'));
say({ type: 'system', subtype: 'init', apiKeySource: 'none', claude_code_version: '9.0.0', tools: shown.concat(process.cwd()) });
process.exit(1);
`;

function standIn(dies = '0') {
  const [project, program, work] = [tempDir(), tempDir(), tempDir()];
  writeFiles(project, { 'package.json': '{}' });
  writeFiles(program, { 'stand-in.mjs': STAND_IN });
  const start = {
    command: [process.execPath, path.join(program, 'stand-in.mjs'), dies] as [string, ...string[]],
    project,
    work,
  };
  return { start, starts: () => readFileSync(path.join(program, 'starts'), 'utf8').length };
}

describe('one start', () => {
  it('reads the stream, the debug file and the names of the fields, and hands on nothing of the workflow', () => {
    process.env.GITHUB_MADE_UP = 'x';
    const found = lookAt(standIn().start);
    delete process.env.GITHUB_MADE_UP;
    const answer = { exitCode: 0, output: '', stderr: '' };
    expect(found).toMatchObject({
      version: '9.0.0',
      signIn: 'none',
      init: ['type', 'subtype', 'apiKeySource', 'claude_code_version', 'tools'],
      hooks: {
        SessionStart: ['session_id', 'hook_event_name', 'source'],
        UserPromptSubmit: ['session_id', 'hook_event_name', 'source'],
      },
      answers: [
        { event: 'SessionStart', ...answer },
        { event: 'UserPromptSubmit', ...answer },
      ],
      namesSkipped: true,
    });
    expect(found.tools).toHaveLength(1);
    expect(found.skipped).toHaveLength(1);
    expect(found.skipped[0]).toMatch(/\.claude[\\/]settings\.json: hooks\.MadeUpEvent/);
  });

  it('says why when the program does not start', () => {
    const found = lookAt({ command: [path.join(tempDir(), 'nowhere')], project: tempDir(), work: tempDir() });
    expect(found.version).toBeUndefined();
    expect(found.problem).toContain('ENOENT');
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

describe('a start that fails', () => {
  it.each([
    ['0', 1, true],
    ['2', 3, true],
  ])('is tried again: %s failed, %i starts', (dies, count, isSeen) => {
    const { start, starts } = standIn(dies);
    expect(lookPatiently(start).version !== undefined).toBe(isSeen);
    expect(starts()).toBe(count);
  });

  it.each([
    ['beside-the-kit', true],
    ['always', false],
  ])('three times is looked at in an empty project: %s', (dies, startsAlone) => {
    const { start, starts } = standIn(dies);
    expect(lookPatiently(start)).toMatchObject({ version: undefined, problem: 'gone', startsAlone });
    expect(starts()).toBe(4);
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

  it('runs no install script of anything it fetches', () => {
    const installs = workflow.match(/npm (?:ci|install) .*/g) ?? [];
    expect(installs).toHaveLength(3);
    for (const install of installs) expect(install).toContain('--ignore-scripts');
  });

  it('starts the program of the day in its last step only', () => {
    const steps = workflow.split(/\n {6}- /);
    expect(steps.findIndex((step) => step.includes('newest-claude.mjs "'))).toBe(steps.length - 1);
  });
});
