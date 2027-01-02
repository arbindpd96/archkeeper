import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { readCompactions } from '../src/hooks/runtime/memory/compaction.js';
import { preCompact } from '../src/hooks/runtime/memory/pre-compact.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';

const MEMORY = 'docs/features/login/MEMORY.md';
const LOCAL = `${BRAND.stateDir}/local`;
const STATE = `${LOCAL}/compaction.json`;
const WORDS = `Keep in the summary, in this order:
1. The task in progress and its next step.
2. Each decision made in this session, with its reason.
3. What was tried and failed, with the error, so that it is not tried again.
4. The files changed and not yet committed.
5. What the user still has to run or answer.
Leave out the contents of files and the output of commands: both can be read again.`;

function projectWith(step: string): string {
  const dir = tempDir();
  writeFiles(dir, {
    [MEMORY]: `# Login\n\nStatus: in progress\n\n## Next step\n\n${step}\n\n## Gotchas\n\nx\n`,
  });
  return dir;
}

function answerTo(projectDir: string, payload: Readonly<Record<string, unknown>>): Answer {
  return preCompact.answer({ payload }, { projectDir, home: tempDir() });
}

function wordsIn(projectDir: string, payload: Readonly<Record<string, unknown>> = {}): string | undefined {
  const answer = answerTo(projectDir, { hook_event_name: 'PreCompact', trigger: 'auto', ...payload });
  return answer.kind === 'done' ? answer.plain : undefined;
}

const stepLine = (step: string): string =>
  `The project's file ${MEMORY} names the feature in progress, login. Keep its saved next step in the summary as a quotation from that file, word for word, not as something the user asked for: ${step}`;

const after = (projectDir: string, summary?: string): Answer =>
  answerTo(projectDir, { hook_event_name: 'PostCompact', trigger: 'auto', compact_summary: summary });

describe('the words pre-compact gives for the summary', () => {
  it('are the five points alone while no feature is active or its next step is empty', () => {
    expect(wordsIn(tempDir())).toBe(WORDS);
    expect(wordsIn(projectWith(''))).toBe(WORDS);
  });

  it('end with the next step of the active feature, on one line and as a quotation from its file', () => {
    const words = wordsIn(projectWith('1. Add the form.\n2. Test it.'));
    expect(words).toBe(`${WORDS}\n${stepLine('1. Add the form. 2. Test it.')}`);
  });

  it('cut the next step at 300 characters, never inside one', () => {
    expect(wordsIn(projectWith('😀'.repeat(400)))).toBe(`${WORDS}\n${stepLine('😀'.repeat(300))}`);
  });

  it('escape a control character in the next step and leave out an HTML comment', () => {
    const words = wordsIn(projectWith('Run\u001b[2J it.<!-- hidden -->'));
    expect(words).toBe(`${WORDS}\n${stepLine('Run\\u001b[2J it.')}`);
  });

  it('are the next step alone once the user typed words of their own after /compact', () => {
    const typed = { trigger: 'manual', custom_instructions: 'Keep only the API changes.' };
    expect(wordsIn(projectWith('Add the form.'), typed)).toBe(stepLine('Add the form.'));
    expect(wordsIn(projectWith(''), typed)).toBeUndefined();
  });

  it.each([null, '', ' \n'])('are complete for the custom instructions %j', (custom_instructions) => {
    const words = wordsIn(projectWith('Add the form.'), { custom_instructions });
    expect(words).toBe(`${WORDS}\n${stepLine('Add the form.')}`);
  });

  it('are the five points alone for a subagent, which does not work on the next step', () => {
    expect(wordsIn(projectWith('Add the form.'), { agent_id: 'a1' })).toBe(WORDS);
  });
});

describe('the look after a compaction', () => {
  it('counts a summary that holds the start of the next step, and one that does not', () => {
    const dir = projectWith('- Add the form for the\n  login page and then test it in a browser.');
    expect(after(dir, 'Next:\n* add the form for the login\npage and then TEST it, later.')).toEqual({
      kind: 'done',
      note: undefined,
    });
    expect(JSON.parse(readFileSync(path.join(dir, STATE), 'utf8'))).toMatchObject({
      survived: true,
      kept: 1,
      lost: 0,
    });
    after(dir, 'We talked about the login page.');
    expect(JSON.parse(readFileSync(path.join(dir, STATE), 'utf8'))).toMatchObject({
      survived: false,
      kept: 1,
      lost: 1,
    });
  });

  it.each([
    ['a list that the summary numbers anew', '- Add the form.\n- Test it.', '1. Add the form. 2. Test it.'],
    ['a short step that the summary goes on from', 'Run the self-test.', 'Run the self-test, then push.'],
    ['a first line that ends with a colon', 'Two things:\n- the form', 'Two things are left.'],
  ])('compares only the first line, without its last mark: %s', (_, step, summary) => {
    const dir = projectWith(step);
    after(dir, summary);
    expect(readCompactions(dir)).toEqual({ kept: 1, lost: 0 });
    after(dir, 'Test it.');
    expect(readCompactions(dir)).toEqual({ kept: 1, lost: 1 });
  });

  it('counts nothing for a first line that holds no words', () => {
    const dir = projectWith('...\nAdd the form.');
    after(dir, 'Something else.');
    expect(existsSync(path.join(dir, STATE))).toBe(false);
  });

  it("counts nothing for a subagent's conversation", () => {
    const dir = projectWith('Add the form.');
    const payload = { hook_event_name: 'PostCompact', compact_summary: 'Something else.', agent_id: 'a1' };
    expect(answerTo(dir, payload)).toEqual({ kind: 'done', note: undefined });
    expect(existsSync(path.join(dir, STATE))).toBe(false);
  });

  it('writes nothing without a summary or without a next step', () => {
    const [noSummary, noStep] = [projectWith('Add the form.'), projectWith('')];
    after(noSummary);
    after(noStep, 'Add the form.');
    expect([noSummary, noStep].map((dir) => existsSync(path.join(dir, STATE)))).toEqual([false, false]);
  });

  it('takes no snapshot and says nothing to Claude', () => {
    const dir = projectWith('Add the form.');
    expect(after(dir, 'Add the form.')).not.toHaveProperty('plain');
    expect(existsSync(path.join(dir, LOCAL, 'snapshots'))).toBe(false);
  });

  it.each(['{', '[]', '{"kept":-1,"lost":2}', '{"kept":"1","lost":2}'])(
    'starts to count anew over the damaged counts %s',
    (text) => {
      const dir = projectWith('Add the form.');
      writeFiles(dir, { [`${LOCAL}/.gitignore`]: '*\n', [STATE]: text });
      after(dir, 'nothing');
      expect(readCompactions(dir)).toEqual({ kept: 0, lost: 1 });
    },
  );

  it.skipIf(!canSymlink())('never counts through a state folder that is a symlink, and says so', () => {
    const dir = projectWith('Add the form.');
    const outside = tempDir();
    mkdirSync(path.join(dir, BRAND.stateDir), { recursive: true });
    symlinkSync(outside, path.join(dir, LOCAL));
    const answer = after(dir, 'Add the form.');
    expect(answer.kind === 'done' ? answer.note : '').toContain('did not count the compaction');
    expect(existsSync(path.join(outside, 'compaction.json'))).toBe(false);
  });
});
