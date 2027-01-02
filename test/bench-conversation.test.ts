import { readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { liveCredential } from '../benchmarks/harness/credential.js';
import { withoutMachine } from '../benchmarks/harness/machine-names.js';
import { subjectOf, withoutPerson } from '../benchmarks/harness/person-names.js';
import { REPO } from '../benchmarks/harness/project.js';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { type Plan, runBenchmark } from '../benchmarks/harness/runs.js';
import type { Project, Session } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { tempDir } from './helpers.js';

const PLAN: Plan = {
  mode: 'dry',
  scenarios: [smoke],
  runs: 1,
  limits: { capUsd: 5, perRunUsd: 1 },
  commit: 'c0ffee',
};
const BARE = recordedSession();
const FAKE_TOKEN = ['not', 'a', 'real', 'token'].join('-');
const ADDRESS = 'some.one+x@made-up-mail.co.uk';
const MADE_UP_ID = '01234567-89ab-cdef-0123-456789abcdef';

interface Saved {
  readonly start: string;
  readonly arm: string;
  readonly sessions: readonly { prompt: string; entries: readonly Record<string, unknown>[] }[];
}

const assistant = (...content: object[]): object => ({ type: 'assistant', message: { content } });
const answer = (...content: object[]): object => ({ type: 'user', message: { content } });

/** Plays the bare recording in both arms, with these events before its result. */
const adding =
  (events: (project: Project) => readonly object[]): Session =>
  (request) => {
    const { stream } = BARE({ ...request, arm: 'without' });
    const added = events(request.project).map((event) => JSON.stringify(event));
    return { stream: [...added, stream].join('\n') };
  };

function keep(session: Session, plan: Plan = PLAN) {
  let saved: string[] = [];
  const results: string[] = [];
  const said: string[] = [];
  runBenchmark(plan, session, {
    result: (line) => results.push(line),
    progress: (text) => said.push(text),
    conversations: { save: (line) => saved.push(line), empty: () => (saved = []) },
  });
  const lines = saved.map((line) => JSON.parse(line) as Saved);
  // The bare recording counts in the arm without the kit alone.
  const sessions = lines.find(({ arm }) => arm === 'without')?.sessions ?? [];
  return { text: saved.join('\n'), saved: lines, sessions, results, said };
}

describe('the conversations of a start', () => {
  it('hold the request, the answers, the tool calls with their results and the hooks, in order', () => {
    const { saved, sessions, results } = keep(
      adding(() => [
        {
          type: 'system',
          subtype: 'hook_response',
          hook_event: 'Stop',
          hook_name: 'Stop',
          stdout: 'Run the tests.',
        },
        assistant(
          { type: 'text', text: 'I look first.' },
          { type: 'tool_use', id: 't9', name: 'Bash', input: { command: 'ls' } },
        ),
        answer({
          type: 'tool_result',
          tool_use_id: 't9',
          content: [{ type: 'text', text: 'a.ts' }, { type: 'image' }],
        }),
        { type: 'user', message: { content: 'Go on.' }, parent_tool_use_id: 't9' },
      ]),
    );
    expect(saved).toHaveLength(2);
    expect(saved[0]?.start).toBe((JSON.parse(results[0] ?? '') as Saved).start);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.prompt).toBe(smoke.prompt);
    expect(sessions[0]?.entries.slice(0, 5)).toEqual([
      { by: 'hook', event: 'Stop', name: 'Stop', exitCode: null, stdout: 'Run the tests.', stderr: '' },
      { by: 'claude', text: 'I look first.' },
      { by: 'claude', call: 't9', tool: 'Bash', input: { command: 'ls' } },
      { by: 'tool', call: 't9', output: 'a.ts\n(image)', failed: false },
      { by: 'claude-code', text: 'Go on.', inside: 't9' },
    ]);
  });

  it('leave out the thinking and all that the stream says about the account', () => {
    const { text } = keep(
      adding(() => [
        { type: 'rate_limit_event', rate_limit_info: { utilization: 'PRIVATE' } },
        { type: 'auth_status', output: ['PRIVATE'] },
        {
          type: 'assistant',
          usage_report: 'PRIVATE',
          message: { id: 'PRIVATE', content: [{ type: 'thinking', thinking: 'PRIVATE' }] },
        },
        { type: 'user', tool_use_result: 'PRIVATE', session_id: 'PRIVATE', message: { content: [] } },
      ]),
    );
    expect(text).toContain('{"by":"claude","leftOut":"thinking"}');
    expect(text).not.toContain('PRIVATE');
  });

  it("leave out Claude Code's own errors, and put names in place of what leads to the person", () => {
    const limit = `organization's rate limit (org: ${MADE_UP_ID}) PRIVATE`;
    const { text, saved, sessions, results } = keep(
      adding(() => [
        { type: 'assistant', error: 'rate_limit', message: { content: [{ type: 'text', text: limit }] } },
        {
          type: 'assistant',
          message: { model: '<synthetic>', content: [{ type: 'text', text: 'PRIVATE' }] },
        },
        assistant({ type: 'text', text: `I ask ${ADDRESS} about ${MADE_UP_ID}.` }),
        answer({ type: 'tool_result', tool_use_id: 't', content: `from ${ADDRESS}, req_011CAbCdEfGh` }),
      ]),
    );
    expect(text).not.toContain('PRIVATE');
    expect(sessions[0]?.entries.slice(0, 4)).toEqual([
      { by: 'claude-code', leftOut: 'an error of its own' },
      { by: 'claude-code', leftOut: 'an error of its own' },
      { by: 'claude', text: 'I ask <address> about <id>.' },
      { by: 'tool', call: 't', output: 'from <address>, <id>', failed: false },
    ]);
    expect(saved[0]?.start).toBe((JSON.parse(results[0] ?? '') as Saved).start);
  });

  it('hold nothing of a run that does not count', () => {
    const { saved } = keep(adding(() => [assistant({ type: 'text', text: 'Said in both arms.' })]));
    const bySide = saved.map(({ arm, sessions }) => [arm, JSON.stringify(sessions).includes('Said in both')]);
    expect(bySide).toEqual([
      ['with', false],
      ['without', true],
    ]);
  });

  it('say that a run does not count when its line in the results held a secret', () => {
    const counted: unknown[] = [];
    const session: Session = (request) => {
      const { stream } = BARE(request);
      return { stream: stream.replace('"model":"', `"model":"ghp_${'a'.repeat(36)}`) };
    };
    const sink = { save: (line: string) => counted.push(JSON.parse(line)), empty: () => undefined };
    const run = () =>
      runBenchmark(PLAN, session, {
        result: () => undefined,
        progress: () => undefined,
        conversations: sink,
      });
    expect(run).toThrow('likely secret');
    expect(counted).toMatchObject([{ counted: false }]);
  });

  it('name no folder of the machine, in no value and no property name', () => {
    const { text } = keep(
      adding(({ dir, env }) => [
        assistant({
          type: 'tool_use',
          id: 't',
          name: 'Write',
          input: { file_path: path.join(dir, 'a.ts'), [dir]: env.HOME },
        }),
        answer({
          type: 'tool_result',
          tool_use_id: 't',
          content: `${homedir()} ${REPO} ${path.dirname(dir)}`,
        }),
      ]),
    );
    expect(text).toContain('"<project>":"<home>"');
    expect(text).toContain('<work>');
    for (const folder of [homedir(), REPO, tmpdir()]) {
      expect(text).not.toContain(JSON.stringify(folder).slice(1, -1));
    }
  });

  it.each([
    ['the token in use', () => FAKE_TOKEN, "the plan's token in use"],
    ['another likely secret', () => `ghp_${'a'.repeat(36)}`, 'GitHub'],
    ['a secret in a path that is taken out', ({ dir }: Project) => `${dir}/ghp_${'a'.repeat(36)}`, 'GitHub'],
  ])('are kept back as a whole when one holds %s, and the results stay', (_, secret, called) => {
    const credential = liveCredential({
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      CLAUDE_CODE_OAUTH_TOKEN: FAKE_TOKEN,
    });
    let sessions = 0;
    const session: Session = (request) => {
      sessions += 1;
      const text = sessions === 2 ? secret(request.project) : 'Nothing here.';
      return adding(() => [assistant({ type: 'text', text })])(request);
    };
    const { text, results, said } = keep(session, { ...PLAN, runs: 2, credential });
    expect(text).toBe('');
    expect(results).toHaveLength(4);
    const message = said.filter((line) => line.includes('kept back'));
    expect(message).toHaveLength(1);
    expect(message[0]).toContain(called);
    expect(message[0]).not.toContain(secret({ dir: '', env: {} }));
  });

  it('go to a new file that check passes, and that check refuses once it was emptied', () => {
    const dir = tempDir();
    const file = path.join(dir, 'conversations.jsonl');
    const io = { env: {}, stdout: () => undefined, stderr: () => undefined };
    const args = ['--scenario', 'smoke', '--out', path.join(dir, 'results.jsonl'), '--conversations', file];
    expect(main(args, io)).toBe(0);
    expect(readFileSync(file, 'utf8').trimEnd().split('\n')).toHaveLength(2);
    expect(main(['check', file], io)).toBe(0);
    expect(main(['--scenario', 'smoke', '--conversations', file], io)).toBe(1);
  });
});

describe("the names in place of a person's details", () => {
  it.each([
    [`Mail ${ADDRESS}.`, 'Mail <address>.'],
    [`org ${MADE_UP_ID.toUpperCase()}`, 'org <id>'],
    ['resets 3pm (Europe/Paris)', 'resets 3pm (<time zone>)'],
    [
      'a@example.com, b@shop.example.org and c@x.test stay',
      'a@example.com, b@shop.example.org and c@x.test stay',
    ],
    ['npx kit@0.4.0 and @scope/name@1.2.3', 'npx kit@0.4.0 and @scope/name@1.2.3'],
    ['req_id, user_name and toolu_01AbCdEfGh', 'req_id, user_name and toolu_01AbCdEfGh'],
    ['It resets the list (all of it).', 'It resets the list (all of it).'],
  ])('turn %j into %j', (text, cleaned) => {
    expect(withoutPerson(text)).toBe(cleaned);
  });

  it.each([
    ['API Error: 401 OAuth token has expired', 'the sign-in'],
    [`You have hit your limit, ${ADDRESS}`, 'a limit of the account'],
    ['connect ECONNREFUSED 1.2.3.4', 'the network'],
    ['There is an issue with the selected model', 'the model'],
    ["error: unknown option '--x'", 'an option'],
    [`Hello ${ADDRESS}`, 'something we have no name for'],
  ])('an error such as %j is about %s', (error, subject) => {
    expect(subjectOf(error)).toBe(subject);
  });
});

describe('the names in place of paths', () => {
  const clean = withoutMachine({ dir: '/work/bench-x/project', env: { HOME: '/work/bench-x/home' } });

  it.each([
    ['cat /work/bench-x/project/src/a.ts', 'cat <project>/src/a.ts'],
    ['~ is /work/bench-x/home.', '~ is <home>.'],
    ['projects/-work-bench-x-project/notes.md', 'projects/<project>/notes.md'],
    ['file:///home/someone/x and /Users/some.one', 'file://<user>/x and <user>'],
    [
      String.raw`C:\Users\someone\x and {"p":"C:\\Users\\someone\\x"}`,
      String.raw`<user>\x and {"p":"<user>\\x"}`,
    ],
    ['The homepage lists all users.', 'The homepage lists all users.'],
  ])('turn %j into %j', (text, cleaned) => {
    expect(clean(text)).toBe(cleaned);
  });
});
