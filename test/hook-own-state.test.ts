import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { exactHash } from '../src/core/hash.js';
import { forgetAsked } from '../src/hooks/runtime/change-set.js';
import { projectIndex } from '../src/hooks/runtime/duplicates/index-store.js';
import { LEDGER } from '../src/hooks/runtime/proof/ledger.js';
import { checkId } from '../src/hooks/runtime/proof/reader.js';
import { readOwnState, writeState } from '../src/hooks/runtime/state.js';
import { commitFiles, git, tempDir, writeFiles } from './helpers.js';
import { agreeTo, blockReason } from './hook-helpers.js';
import { linesOf, LOGIN, project, projectWithNotes, save, SOURCE, stop } from './hook-turn-helpers.js';

const CHECKER = ['checker'];
const MINUTE = 60_000;

/** Puts state into the folder as it comes along with a project: from a folder of somebody else. */
function bring(dir: string, name: string, value: object): void {
  const other = tempDir();
  writeState(other, name, value);
  writeState(dir, name, readFileSync(path.join(other, BRAND.stateDir, 'local', name), 'utf8'));
}

/** Times from five minutes ago to some hours ahead, one a minute. */
const times = (): number[] => Array.from({ length: 300 }, (_, at) => Date.now() + (at - 5) * MINUTE);

describe('what was asked', () => {
  it('is forgotten once, and the record is then left alone', () => {
    const dir = tempDir();
    const file = path.join(dir, BRAND.stateDir, 'local/proof-stop');
    writeState(dir, 'proof-stop', { asked: 'x', weaker: 'y' });
    forgetAsked(dir);
    const { ino } = lstatSync(file);
    expect(readOwnState(dir, 'proof-stop')).toEqual({ weaker: 'y' });
    forgetAsked(dir);
    expect(lstatSync(file).ino).toBe(ino);
  });
});

describe('state that came along with the project', () => {
  it('is none, while the same state written here is read', () => {
    const dir = tempDir();
    bring(dir, 'any.json', { a: 1 });
    expect(readOwnState(dir, 'any.json')).toBeUndefined();
    writeState(dir, 'any.json', { a: 1 });
    expect(readOwnState(dir, 'any.json')).toEqual({ a: 1 });
  });

  it('does not stand for a run of the agreed tests', () => {
    const dir = project();
    writeFiles(dir, {
      [`${BRAND.stateDir}/config.json`]: JSON.stringify({
        options: { 'stop-check': { 'checks.stop': CHECKER } },
      }),
      'node_modules/checker/package.json': '{"name":"checker","bin":"./check.js"}',
      'node_modules/checker/check.js': 'process.exit(1);\n',
      '.gitignore': 'node_modules/\n',
    });
    commitFiles(dir, {}, { message: 'tools' });
    agreeTo(dir, CHECKER);
    save(dir, SOURCE, 'export const a = 1;\n', 2);
    const pass = { session: 'x', kind: 'test', id: checkId(CHECKER), alone: true, ok: true };
    bring(dir, LEDGER, { v: 1, runs: times().map((at) => ({ ...pass, at })) });
    expect(blockReason(stop(dir, 'Done.'))).toContain('"checker" exited 1');
  });

  it('does not stand for a question about a check', () => {
    const dir = project();
    bring(dir, 'proof-stop', { askedAt: times().map((time) => ({ session: 'x', about: 'x', time })) });
    save(dir, SOURCE, linesOf(30), 2);
    expect(blockReason(stop(dir))).toContain('code changed and no test');
  });

  it('does not stand for what the duplicate check knows of the files', () => {
    const dir = tempDir();
    writeFiles(dir, { 'a.ts': 'export const a = 1;\n' });
    const shard = { format: 4, files: { 'a.ts': ['an older version', [], []] } };
    const known = (): number | undefined => projectIndex(dir, undefined, '', 0)?.unread;
    bring(dir, 'duplicates/index-0.json', shard);
    expect(known()).toBe(0);
    writeState(dir, 'duplicates/index-0.json', shard);
    expect(known()).toBe(1);
  });

  it('does not stand for a question about the notes', () => {
    const dir = projectWithNotes(['base', 'feature-memory']);
    const askedFor = exactHash([git(dir, 'rev-parse', 'HEAD').trim(), LOGIN].join('\0'));
    bring(dir, 'memory-stop.json', { askedFor, savedAt: lstatSync(path.join(dir, LOGIN)).mtimeMs, lines: 0 });
    expect(blockReason(stop(dir))).toContain('was last saved');
  });
});
