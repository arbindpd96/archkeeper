import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { MADE_UP_LINE } from '../benchmarks/verdict/report.js';
import type { ResultLine } from '../benchmarks/verdict/results-file.js';
import { jsonl, linesOf } from './bench-verdict-helpers.js';
import { tempDir, writeFiles } from './helpers.js';

const place = vi.hoisted(() => ({ repo: undefined as string | undefined }));

// As it will be once every task of the method page is judged.
vi.mock('../benchmarks/verdict/answer-words.js', async (original) => {
  const { MEASURES } = await import('../benchmarks/verdict/measures.js');
  return { ...(await original<object>()), TASKS: Object.keys(MEASURES) };
});

vi.mock('../benchmarks/harness/project.js', async (original) => {
  const real = await original<{ REPO: string }>();
  return {
    ...real,
    get REPO() {
      return place.repo ?? real.REPO;
    },
  };
});

/** Runs the command on these lines. `repo` is what it takes for this repository. */
function run(lines: readonly ResultLine[], repo?: string, ...more: string[]) {
  place.repo = repo;
  const dir = tempDir();
  writeFiles(dir, { 'results.jsonl': jsonl(lines) });
  const written = { stdout: '', stderr: '' };
  const code = main(['answer', path.join(dir, 'results.jsonl'), ...more], {
    env: {},
    stdout: (text) => (written.stdout += text),
    stderr: (text) => (written.stderr += text),
  });
  return { code, ...written };
}

describe('npm run bench -- answer, once every task is judged', () => {
  it('prints the words alone for a file in the repository, and says beside them which answer it is', () => {
    const { code, stdout, stderr } = run(linesOf(), tmpdir());
    expect(stdout).toMatch(/^We could not show it/);
    expect(stdout).not.toContain('NOT-PUBLISHED-YET');
    expect({ code, stderr }).toEqual({ code: 0, stderr: 'It is answer B.\n' });
  });

  it('ends with 1 while the file is not in the repository, since the answer links to it', () => {
    const { code, stdout } = run(linesOf());
    expect(stdout).toContain('(NOT-PUBLISHED-YET)');
    expect(code).toBe(1);
  });

  it('prints no word of an answer for a wrong file, and ends with 1', () => {
    const { code, stdout, stderr } = run(linesOf().slice(1), tmpdir());
    expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
    expect(stderr).toContain('The results file itself is wrong');
  });

  it('puts the words on made-up data under a warning, and ends with 1', () => {
    const lines = linesOf().map((line) => ({ ...line, madeUp: true }));
    const { code, stdout } = run(lines, tmpdir());
    expect(stdout.startsWith(`${MADE_UP_LINE}\n\n`)).toBe(true);
    expect(code).toBe(1);
  });

  it('takes no answer by hand', () => {
    expect(run(linesOf(), tmpdir(), '--case', 'A')).toMatchObject({ code: 1, stdout: '' });
    expect(run(linesOf(), tmpdir(), 'A')).toMatchObject({ code: 1, stdout: '' });
  });
});
