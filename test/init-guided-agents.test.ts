import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIRST_TASK_FILE } from '../src/cli/init-guided.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitRan, runInit } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { CONFIG, read } from './update-helpers.js';

const QUESTION = 'Do you also use another coding agent in this project?';
const NOT_PLAIN = /--|preset|module|hook|skill|stack/i;
const TYPED = 'a recipe site';
const SHARED = { sharedSkills: true };
const ALL_OPTIONS = {
  'first-task': { building: TYPED },
  base: { geminiCli: true },
  'architecture-map': SHARED,
  'feature-memory': SHARED,
  knowledge: SHARED,
};

function optionsOf(dir: string): unknown {
  return (JSON.parse(read(dir, CONFIG)) as { options?: unknown }).options;
}

function guided(
  dir: string,
  answers: readonly (string | boolean | undefined)[],
  args: readonly string[] = [],
): Promise<InitRan> {
  return runInit(dir, ['--guided', ...args], { interactive: true, answers });
}

/** A project with files of Codex and Gemini CLI. */
function withAgentFiles(): string {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, { '.codex/config.toml': '', 'GEMINI.md': '# Mine\n' });
  return dir;
}

describe('init --guided and other coding agents', () => {
  it('asks a third plain question where the project has files of one, and keeps every answer', async () => {
    const dir = withAgentFiles();
    const ran = await guided(dir, [TYPED, 'basics', 'codex,gemini', true]);
    expect(ran.code).toBe(0);
    expect(ran.asked).toHaveLength(4);
    expect(ran.asked[2]).toBe(
      `${QUESTION}: No, only Claude Code () | Codex and Gemini CLI (found in this project) | Codex () | Gemini CLI ()`,
    );
    expect(ran.defaults[2]).toBe('codex,gemini');
    expect(ran.asked.filter((question) => NOT_PLAIN.test(question))).toEqual([]);
    expect(optionsOf(dir)).toEqual(ALL_OPTIONS);
    expect(existsSync(path.join(dir, FIRST_TASK_FILE))).toBe(true);
    expect(read(dir, 'GEMINI.md')).toContain('@./AGENTS.md');
  });

  it('records the typed line beside the options of the agents --agents names, and does not ask', async () => {
    const dir = withAgentFiles();
    const ran = await guided(dir, [TYPED, 'basics', true], ['--agents', 'codex,gemini']);
    expect(ran.asked.map((question) => question.startsWith(QUESTION))).toEqual([false, false, false]);
    expect(optionsOf(dir)).toEqual(ALL_OPTIONS);
  });

  it('asks nothing about agents where the project has files of none', async () => {
    const ran = await guided(fixtureCopy('ts-app').dir, ['', 'basics', true]);
    expect([ran.code, ran.asked.length, ran.asked[2]]).toEqual([0, 3, 'Apply this plan?']);
  });

  it('records nothing for a no, and writes nothing when the question is cancelled', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { '.cursor/rules/a.md': '' });
    const before = projectText(dir);
    expect((await guided(dir, ['', 'basics', undefined])).code).toBe(1);
    expect(projectText(dir)).toBe(before);
    const ran = await guided(dir, ['', 'basics', 'none', true]);
    expect(ran.asked[2]).toBe(`${QUESTION}: No, only Claude Code () | Cursor (found in this project)`);
    expect(optionsOf(dir)).toBeUndefined();
  });
});
