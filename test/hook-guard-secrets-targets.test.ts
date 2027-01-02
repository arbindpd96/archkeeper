import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { guardSecrets } from '../src/hooks/runtime/secrets/guard.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';
import { hookAnswer } from './hook-helpers.js';
import { processorTime, timeLimit, UNDER_TEN_SECONDS } from './time-limit.js';

const harmlessEdit = { old_string: 'x = 1', new_string: 'x = 2' };
const tokenStart = "const token = 'ghp_' + suffix;\n";
const completesToken = { old_string: "' + suffix", new_string: `${'d'.repeat(36)}'` };
const tokenReason = 'possible GitHub token';

/** Runs guard-secrets on an edit of `file_path` in a project at `projectDir`, in-process. */
function verdictFor(
  file_path: string,
  edit: Record<string, unknown>,
  projectDir = tempDir(),
): { decision: string; reason: string } {
  const { outcome, reason } = hookAnswer(
    guardSecrets,
    { tool_input: { file_path, ...edit } },
    { projectDir },
  );
  return { decision: outcome, reason };
}

describe('guard-secrets on files outside the project', () => {
  it('allows a harmless edit to a file outside the project', () => {
    const outside = tempDir();
    writeFiles(outside, { 'memory/notes.md': 'x = 1\n' });
    expect(verdictFor(path.join(outside, 'memory', 'notes.md'), harmlessEdit).decision).toBe('allow');
  });

  it('denies a secret written into a file outside the project', () => {
    const outside = tempDir();
    writeFiles(outside, { 'a.ts': 'x = 1\n' });
    const edit = { old_string: 'x = 1', new_string: `x = 'ghp_${'e'.repeat(36)}'` };
    expect(verdictFor(path.join(outside, 'a.ts'), edit).decision).toBe('deny');
  });

  it('replays an edit on a file outside the project and asks when it completes a token', () => {
    const outside = tempDir();
    writeFiles(outside, { 'a.ts': tokenStart });
    expect(verdictFor(path.join(outside, 'a.ts'), completesToken).reason).toContain(tokenReason);
  });

  it('trusts a marked line already in a file outside the project, as in any other file', () => {
    const line = `const fixture = 'ghp_${'a'.repeat(36)}'; // ${BRAND.markerPrefix}:allow-secret`;
    const outside = tempDir();
    writeFiles(outside, { 'a.test.ts': `${line}\n` });
    expect(verdictFor(path.join(outside, 'a.test.ts'), { content: line }).decision).toBe('allow');
  });

  it('asks when an edit through a hardlink outside the project completes a token in a project file', () => {
    const dir = tempDir();
    writeFiles(dir, { 'src/a.ts': tokenStart });
    const link = path.join(tempDir(), 'a.ts');
    linkSync(path.join(dir, 'src', 'a.ts'), link);
    expect(verdictFor(link, completesToken, dir).reason).toContain(tokenReason);
  });

  it('asks when an edit through a case-variant path completes a token', (context) => {
    const root = tempDir();
    writeFiles(root, { 'Proj/src/a.ts': tokenStart });
    const variant = path.join(root, 'proj', 'src', 'a.ts');
    if (!existsSync(variant)) context.skip();
    expect(verdictFor(variant, completesToken, path.join(root, 'Proj')).reason).toContain(tokenReason);
  });
});

describe.skipIf(!canSymlink())('guard-secrets through symlinks', () => {
  /** Makes a project whose CLAUDE.md is a symlink to an AGENTS.md holding `content`. */
  const linkedClaudeMd = (content: string) => {
    const dir = tempDir();
    writeFiles(dir, { 'AGENTS.md': content });
    symlinkSync(path.join(dir, 'AGENTS.md'), path.join(dir, 'CLAUDE.md'));
    return { file: path.join(dir, 'CLAUDE.md'), dir };
  };

  it('allows a harmless edit through a symlink to a project file', () => {
    const { file, dir } = linkedClaudeMd('x = 1\n');
    expect(verdictFor(file, harmlessEdit, dir).decision).toBe('allow');
  });

  it('asks when an edit through a symlink completes a token', () => {
    const { file, dir } = linkedClaudeMd(tokenStart);
    expect(verdictFor(file, completesToken, dir).reason).toContain(tokenReason);
  });

  it('replays an edit through a symlink to a file outside the project', () => {
    const dir = tempDir();
    const outside = tempDir();
    writeFiles(outside, { 'real.ts': tokenStart });
    symlinkSync(path.join(outside, 'real.ts'), path.join(dir, 'link.ts'));
    expect(verdictFor(path.join(dir, 'link.ts'), completesToken, dir).reason).toContain(tokenReason);
  });

  it('asks before a write through a symlink it cannot resolve, such as one to a missing .env', () => {
    const dir = tempDir();
    symlinkSync(path.join(dir, '.env.local'), path.join(dir, 'notes.txt'));
    const verdict = verdictFor(path.join(dir, 'notes.txt'), { content: 'KEY=value\n' }, dir);
    expect(verdict.reason).toContain('could not check this write because its path could not be resolved');
  });

  it.skipIf(process.platform === 'win32')('asks without opening a FIFO behind a symlink', () => {
    const dir = tempDir();
    execFileSync('mkfifo', [path.join(dir, 'pipe')]);
    symlinkSync(path.join(dir, 'pipe'), path.join(dir, 'a.ts'));
    const verdict = verdictFor(path.join(dir, 'a.ts'), harmlessEdit, dir);
    expect(verdict.reason).toContain('because it is not a regular file');
  });

  it('asks before editing a file whose real name is .env', () => {
    const dir = tempDir();
    writeFiles(dir, { '.env': 'KEY=placeholder\n' });
    symlinkSync(path.join(dir, '.env'), path.join(dir, 'notes.txt'));
    const edit = { old_string: 'placeholder', new_string: 'prod-value' };
    expect(verdictFor(path.join(dir, 'notes.txt'), edit, dir).reason).toContain('.env holds secrets');
  });
});

/** Has the clock move on by `step` milliseconds each time it is read. */
function stepClock(step: number): void {
  let time = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (time += step));
}

describe('guard-secrets edit replay', () => {
  afterEach(() => vi.restoreAllMocks());

  it("resolves a relative file_path against the session's working directory", () => {
    const dir = tempDir();
    writeFiles(dir, { 'sub/a.ts': 'x = 1\n' });
    const payload = { cwd: path.join(dir, 'sub'), tool_input: { file_path: 'a.ts', ...harmlessEdit } };
    expect(hookAnswer(guardSecrets, payload, { projectDir: dir }).outcome).toBe('allow');
  });

  it.each([
    ['curly quotes in the file', '“a” = ghp_ + rest\n', '"a" = ghp_ + rest'],
    ['curly quotes in the edit', '\'a\' = "b" + ghp_ + rest\n', '‘a’ = “b” + ghp_ + rest'],
    ['an escape in the edit', 'é = ghp_ + rest\n', String.raw`\u00e9 = ghp_ + rest`],
    ['an escape in the file', String.raw`\u00E9 = ghp_ + rest`, 'é = ghp_ + rest'],
  ])('replays an edit that Claude Code places despite %s', (_, text, old_string) => {
    const dir = tempDir();
    writeFiles(dir, { 'a.ts': `ghp_${text}` });
    const start = { old_string, new_string: 'd'.repeat(36) };
    expect(verdictFor(path.join(dir, 'a.ts'), start, dir).reason).toContain(tokenReason);
  });

  it('skips an edit without a place and still judges the others of a multi-edit', () => {
    const dir = tempDir();
    writeFiles(dir, { 'a.ts': tokenStart });
    const missing = { old_string: 'not there', new_string: 'x' };
    const file = path.join(dir, 'a.ts');
    expect(verdictFor(file, { edits: [missing, completesToken] }, dir).reason).toContain(tokenReason);
    expect(verdictFor(file, { edits: [missing, { new_string: 'x' }] }, dir).decision).toBe('ask');
    expect(verdictFor(file, { edits: [missing, harmlessEdit] }, dir).decision).toBe('allow');
  });

  it('asks when a multi-edit has too many edits to replay on a file its size', () => {
    const dir = tempDir();
    writeFiles(dir, { 'big.txt': 'x'.repeat(999_000) });
    const edits = Array.from({ length: 60 }, () => ({ old_string: 'x', new_string: 'x' }));
    const verdict = verdictFor(path.join(dir, 'big.txt'), { edits }, dir);
    expect(verdict.reason).toContain('too many to replay in time');
  });

  it('counts replay work as a multi-edit grows a small file, whatever the clock says', () => {
    stepClock(0);
    const dir = tempDir();
    writeFiles(dir, { 'a.ts': 'a' });
    const grow = { old_string: 'a', new_string: `a${'b'.repeat(500_000)}` };
    const rescans = Array.from({ length: 200 }, () => ({ old_string: 'a', new_string: 'a' }));
    const verdict = verdictFor(path.join(dir, 'a.ts'), { edits: [grow, ...rescans] }, dir);
    expect(verdict.reason).toContain('too many to replay in time');
  });

  it.each([
    { step: 1_000, decision: 'allow' },
    { step: 1_001, decision: 'ask' },
  ])('gives three edits 3 seconds: $decision with $step ms for each', ({ step, decision }) => {
    const dir = tempDir();
    writeFiles(dir, { 'a.ts': 'x = 1\n' });
    const edits = Array.from({ length: 3 }, () => ({ old_string: 'x = 1', new_string: 'x = 1' }));
    stepClock(step);
    const verdict = verdictFor(path.join(dir, 'a.ts'), { edits }, dir);
    expect(verdict.decision).toBe(decision);
    if (decision === 'ask') expect(verdict.reason).toContain('too many to replay in time');
  });

  it('asks rather than reading a file that is not a regular file', () => {
    expect(verdictFor(tempDir(), harmlessEdit).reason).toContain('because it is not a regular file');
  });
});

describe('guard-secrets scan cost', () => {
  const budgetMs = timeLimit(3_000, UNDER_TEN_SECONDS);

  it('scans close to 1 MB of adversarial text well within the hook timeout', () => {
    const lines = ['eyJ-', 'a-', 'a.', 'a://b:', 'eyJa.'].map((unit) => unit.repeat(150_000 / unit.length));
    const started = processorTime();
    expect(verdictFor('src/a.ts', { content: lines.join('\n') }).decision).toBe('allow');
    expect(processorTime() - started).toBeLessThan(budgetMs);
  });

  it('asks about an edit that completes a token at the end of a long line, in time', () => {
    const dir = tempDir();
    writeFiles(dir, { 'src/a.ts': `const k = '${'a.'.repeat(150_000)}ghp_${'f'.repeat(35)}Z';\n` });
    const started = processorTime();
    const verdict = verdictFor(path.join(dir, 'src', 'a.ts'), { old_string: "Z'", new_string: "ff'" }, dir);
    expect(processorTime() - started).toBeLessThan(budgetMs);
    expect(verdict.reason).toContain(tokenReason);
  });

  it('asks rather than scanning written text over 1 MB', () => {
    expect(verdictFor('a.ts', { content: 'x'.repeat(1_000_001) }).decision).toBe('ask');
  });
});
