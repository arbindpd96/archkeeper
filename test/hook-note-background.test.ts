import { spawn } from 'node:child_process';
import { existsSync, readdirSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { loadModule } from '../src/core/loader.js';
import { render } from '../src/core/render.js';
import { noteAfter } from '../src/hooks/runtime/proof/check-note.js';
import { LEDGER } from '../src/hooks/runtime/proof/ledger.js';
import { whileNoting } from '../src/hooks/runtime/proof/noting.js';
import { readState, writeState } from '../src/hooks/runtime/state.js';
import { tempDir } from './helpers.js';
import { project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';
import { memoryReader, plainManifest, TEST_BRAND } from './kit-fixtures.js';

/** In milliseconds beside a stop that waits for nothing. A stop that waits for a note to the end waits for 3,500. */
const MOST_WAITED = 2500;
const MARK = 'noting/4242';
const localOf = (dir: string): string => path.join(dir, BRAND.stateDir, 'local');
const marksOf = (dir: string): string[] => {
  const folder = path.join(localOf(dir), 'noting');
  return existsSync(folder) ? readdirSync(folder) : [];
};

/** Leaves the mark of a note that began some time ago. */
function mark(dir: string, msAgo = 0): void {
  writeState(dir, MARK, '');
  const began = new Date(Date.now() - msAgo);
  utimesSync(path.join(localOf(dir), MARK), began, began);
}

/** Ends the turn and says how long that took, in milliseconds. */
function timedStop(dir: string): { asked: boolean; ms: number } {
  const start = Date.now();
  const answer = stop(dir);
  return { asked: JSON.stringify(answer).includes('"block"'), ms: Date.now() - start };
}

// Another program, since the stop holds this one while it waits.
const NOTE_LATER = `
const fs = require('node:fs');
const [list, text, mark] = process.argv.slice(1);
process.stdout.write('ready');
setTimeout(() => { fs.writeFileSync(list, text); fs.rmSync(mark); }, 500);`;

function noteLater(dir: string, text: string): Promise<void> {
  const args = ['-e', NOTE_LATER, path.join(localOf(dir), LEDGER), text, path.join(localOf(dir), MARK)];
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.once('data', () => {
      resolve();
    });
  });
}

/** The list of a project whose tests passed after the last save. */
function passedList(): string {
  const other = project();
  ran(other, 'npm test');
  return readState(other, LEDGER) ?? '';
}

describe('a stop while a note is still being written', () => {
  it('waits for it, and so asks for no check that has just passed', async () => {
    const [dir, passed] = [project(), passedList()];
    mark(dir);
    await noteLater(dir, passed);
    expect(timedStop(dir).asked).toBe(false);
  });

  it('asks as before when no note is on its way', () => {
    expect(timedStop(project()).asked).toBe(true);
  });

  it('waits no longer than a note can take, and then goes on', () => {
    const dir = project();
    mark(dir, 3000);
    const { asked, ms } = timedStop(dir);
    expect(asked).toBe(true);
    expect(ms).toBeGreaterThan(300);
    expect(ms - timedStop(project()).ms).toBeLessThan(MOST_WAITED);
    expect(marksOf(dir)).toEqual([]);
  });

  it('does not wait for one that was stopped halfway long ago, and clears its mark away', () => {
    const dir = project();
    mark(dir, 60_000);
    expect(timedStop(dir).ms - timedStop(project()).ms).toBeLessThan(MOST_WAITED);
    expect(marksOf(dir)).toEqual([]);
  });

  it('does not wait for a mark of next year, which an archive or a clock set back can leave', () => {
    const dir = project();
    mark(dir, -365 * 86_400_000);
    expect(timedStop(dir).ms - timedStop(project()).ms).toBeLessThan(MOST_WAITED);
    expect(marksOf(dir)).toEqual([]);
  });
});

describe('a note', () => {
  it('has its mark only while it is being written, also when it fails', () => {
    const dir = tempDir();
    expect(whileNoting(dir, () => marksOf(dir))).toEqual([String(process.pid)]);
    expect(marksOf(dir)).toEqual([]);
    expect(() =>
      whileNoting(dir, () => {
        throw new Error('no');
      }),
    ).toThrow('no');
    expect(marksOf(dir)).toEqual([]);
  });

  it('leaves no mark for a command that holds no check and no commit', () => {
    const dir = tempDir();
    ran(dir, 'ls');
    expect(existsSync(path.join(localOf(dir), 'noting'))).toBe(false);
  });

  it('puts the check before a save that came while it was being written', () => {
    const dir = project();
    const startedAt = Date.now() - 2000;
    save(dir, SOURCE, 'export const later = 1;\n'.repeat(20), 1 / 60);
    const payload = {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
    };
    noteAfter({ payload: { session_id: 's1', ...payload } }, { projectDir: dir, home: tempDir(), startedAt });
    expect(timedStop(dir).asked).toBe(true);
  });
});

describe('async in a module', () => {
  const load = (event: string) => {
    const hook = { event, script: 'dist/hooks/note.mjs', timeout: 10, async: true };
    const manifest = plainManifest('note', {
      files: [{ to: '.claude/settings.json', strategy: 'json', target: 'project' }],
      hooks: [hook],
    });
    return loadModule(
      'note',
      memoryReader({
        'modules/note/module.json': JSON.stringify(manifest),
        'dist/hooks/note.mjs': 'export {};\n',
      }),
    );
  };

  it('goes into the settings of a hook after a tool call', () => {
    const tree = render([load('PostToolUse')], { stack: [] }, TEST_BRAND);
    expect(tree.get('.claude/settings.json')?.[0]?.content).toContain('"async": true');
  });

  it.each(['PreToolUse', 'PostToolUseFailure', 'Stop', 'SessionStart'])(
    'is refused on %s, where Claude Code has to wait for the answer',
    (event) => {
      expect(() => load(event)).toThrow(/async/);
    },
  );
});
