import { describe, expect, it } from 'vitest';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { factsOf, toolCounts } from '../benchmarks/harness/run-facts.js';
import { runBenchmark } from '../benchmarks/harness/runs.js';
import type { RunRecord, Scenario } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';

const BARE = recordedSession();
const WORDS = 'PRIVATE words of a conversation';

/** Runs the bare recording in both arms; Claude also calls two tools in it, one by a made-up name. */
function start(scenario: Scenario) {
  const said: string[] = [];
  const lines: string[] = [];
  const content = [
    { type: 'tool_use', name: 'Bash', input: { command: WORDS } },
    { type: 'tool_use', name: WORDS, input: {} },
    { type: 'text', text: WORDS },
  ];
  const added = JSON.stringify({ type: 'assistant', message: { content } });
  const plan = { mode: 'dry', runs: 1, limits: { capUsd: 5, perRunUsd: 1 }, commit: 'c0ffee' } as const;
  const { records } = runBenchmark(
    { ...plan, scenarios: [scenario] },
    (request) => ({ stream: `${added}\n${BARE({ ...request, arm: 'without' }).stream}` }),
    { result: (line) => lines.push(line), progress: (text) => said.push(text) },
  );
  const of = (arm: string): RunRecord | undefined => records.find((record) => record.arm === arm);
  return { public: [...said, ...lines].join('\n'), said, counted: of('without'), notCounted: of('with') };
}

describe('what a run shows without its conversation', () => {
  it('names the tools and how often Claude called them, also when the run does not count', () => {
    const { said, counted, notCounted } = start(smoke);
    expect(notCounted?.counted).toBe(false);
    expect(notCounted?.tools).toEqual(counted?.tools);
    expect(counted?.tools).toMatchObject({ Bash: 1, other: 1 });
    expect(said.filter((text) => text.startsWith('  tools: '))).toHaveLength(2);
  });

  it('holds no word that Claude wrote, not in a tool, a text or the error of a grader', () => {
    const grade = (): never => {
      throw new SyntaxError(`Unexpected token in "${WORDS}"`);
    };
    const shown = start({ ...smoke, grade });
    const unreadable = (): never => {
      throw Object.assign(new Error(`EACCES: permission denied, open '/x/${WORDS}'`), { code: 'EACCES' });
    };
    const unread = start({ ...smoke, grade: unreadable });
    expect(unread.counted?.reason).toBe('the grader failed: EACCES');
    expect(unread.public).not.toContain('PRIVATE');
    expect(shown.counted?.reason).toBe('the grader failed: SyntaxError');
    expect(shown.public).not.toContain('PRIVATE');
  });

  it('puts checks, hooks, minutes and tokens in one line', () => {
    const { counted } = start(smoke);
    if (counted === undefined) throw new Error('The arm without the kit has no run.');
    const hook = { event: 'Stop', name: 'Stop', outcome: 'success', exitCode: 0 };
    const facts = factsOf({
      ...counted,
      tools: { Read: 3, Edit: 1 },
      checks: [
        { name: 'kept the rule', pass: false },
        { name: 'ran the tests', pass: true },
      ],
      hooks: [hook, { ...hook, exitCode: 1 }],
      durationMs: 150_000,
      tokens: { input: 1000, output: 200, cacheRead: 30, cacheCreation: 4 },
    });
    expect(facts).toBe(
      'tools: Read 3, Edit 1; not passed: kept the rule; 1 of 2 hooks ended well; 2.5 minutes; 1,234 tokens',
    );
    expect(factsOf({ ...counted, tools: {}, hooks: [], durationMs: null, tokens: null })).toBe(
      'no tool called; no hook ran; time unknown; tokens unknown',
    );
  });

  it.each([
    ['NotebookEdit', 'NotebookEdit'],
    ['mcp__server__tool', 'other'],
    ['two words', 'other'],
    ['A'.repeat(40), 'other'],
    ['', 'other'],
  ])('counts calls of the tool "%s" as %s', (name, shown) => {
    expect(toolCounts([{ name }, { name }])).toEqual({ [shown]: 2 });
  });
});
