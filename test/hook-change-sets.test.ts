import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { memoryStop } from '../src/hooks/runtime/memory/memory-stop.js';
import { noteRuns } from '../src/hooks/runtime/proof/ledger.js';
import { proofAnswer } from '../src/hooks/runtime/proof/proof-stop.js';
import { changeFingerprint } from '../src/hooks/runtime/stop/fingerprint.js';
import { git, tempDir, tempRepo, writeFiles } from './helpers.js';
import { memoryText, setModified } from './hook-helpers.js';

const LOGIN = 'docs/features/login/MEMORY.md';

const hashed = (...parts: readonly string[]): string =>
  createHash('sha256').update(parts.join('\0')).digest('hex');

const stateOf = (dir: string, name: string): string =>
  readFileSync(path.join(dir, BRAND.stateDir, 'local', name), 'utf8');

/** A repository with an active feature, two changed work files, a new one and a changed doc; and its commit. */
function changedRepo(): { dir: string; head: string } {
  const dir = tempRepo({
    [LOGIN]: memoryText(),
    'src/a.ts': 'a\n',
    'src/Z.ts': 'z\n',
    'README.md': '# App\n',
  });
  setModified(dir, LOGIN, -3_600_000);
  writeFiles(dir, { 'src/a.ts': 'a2\n', 'src/Z.ts': 'z2\n', 'src/New.ts': 'n\n', 'README.md': '# New\n' });
  return { dir, head: git(dir, 'rev-parse', 'HEAD').trim() };
}

// A hash of other text would ask every user once more after an update, so these write the text out.
describe('the text each Stop hook hashes for its change set', () => {
  it('is HEAD, the command, and every work file with the hash of its content, for the stop check', () => {
    const { dir, head } = changedRepo();
    const files = ['src/New.ts', hashed('n\n'), 'src/Z.ts', hashed('z2\n'), 'src/a.ts', hashed('a2\n')];
    expect(changeFingerprint(dir, ['npm', 'test'])).toBe(hashed(head, '["npm","test"]', ...files));
  });

  it('is HEAD and every work file, new ones too, for the proof part', () => {
    const { dir, head } = changedRepo();
    noteRuns(dir, []);
    const payload = { stop_hook_active: false, last_assistant_message: 'Done.' };
    proofAnswer({ payload }, { projectDir: dir, home: tempDir() });
    const asked = hashed(head, 'src/New.ts', 'src/Z.ts', 'src/a.ts');
    expect(JSON.parse(stateOf(dir, 'proof-stop'))).toMatchObject({ asked });
  });

  it('is HEAD and the memory file, for memory-stop, beside its save time and how many lines changed', () => {
    const { dir, head } = changedRepo();
    memoryStop.answer({ payload: { stop_hook_active: false } }, { projectDir: dir, home: tempDir() });
    const savedAt = lstatSync(path.join(dir, LOGIN)).mtimeMs;
    expect(JSON.parse(stateOf(dir, 'memory-stop.json'))).toEqual({
      askedFor: hashed(head, LOGIN),
      savedAt,
      lines: 5,
    });
  });
});
