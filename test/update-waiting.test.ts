import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { edit, NEXT, read, reportOf } from './update-helpers.js';
import { onKitLine, WHY } from './update-merge-paths.js';

const EXAMPLE = '\n```text\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> branch\n```\n';

const SKILL = '.claude/skills/resolve/SKILL.md';
const ADVICE = ', by hand or with /resolve in Claude Code:\n';

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

async function conflicted(args: readonly string[] = []): Promise<string> {
  const dir = await initialised();
  onKitLine(dir);
  expect((await runUpdate(dir, ['--yes', ...args], NEXT)).code).toBe(2);
  return dir;
}

describe('update --restore while a conflict waits elsewhere', () => {
  it.each([
    { style: 'markers', waits: 'AGENTS.md' },
    { style: 'rej', waits: 'AGENTS.md.rej' },
  ])('restores the path, lists $waits and exits 2', async ({ style, waits }) => {
    const dir = await conflicted(['--conflict', style]);
    unlinkSync(path.join(dir, WHY));
    const result = await runUpdate(dir, ['--yes', '--json', '--restore', WHY], NEXT);
    expect(result.code).toBe(2);
    expect(reportOf(result.stdout)).toMatchObject({ conflicts: [waits], sidecars: [], exitCode: 2 });
    expect(existsSync(path.join(dir, WHY))).toBe(true);
  });

  it('still restores one path while the block markers of another file are broken', async () => {
    const dir = await initialised();
    edit(dir, 'AGENTS.md', (text) => text.replace('<!-- acmekit:end agent-rules -->\n', ''));
    unlinkSync(path.join(dir, WHY));
    expect((await runUpdate(dir, ['--yes', '--restore', WHY])).code).toBe(0);
    expect(existsSync(path.join(dir, WHY))).toBe(true);
  });
});

describe('update --check and what reads as a conflict', () => {
  it('passes with an example of one in a code block of a skill and of a kit block', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}${EXAMPLE}`);
    edit(dir, 'AGENTS.md', (text) => text.replace('\n## Principles\n', `${EXAMPLE}\n## Principles\n`));
    const result = await runUpdate(dir, ['--check', '--json']);
    expect(reportOf(result.stdout).conflicts).toEqual([]);
    expect(result.code).toBe(0);
  });

  it.each(['<<<<<<< yours\n', '||||||| base\n', '=======\n', '>>>>>>> '])(
    'exits 2 when the user deleted only the line %j',
    async (marker) => {
      const dir = await conflicted();
      const kept = read(dir, 'AGENTS.md').split(/(?<=\n)/u);
      edit(dir, 'AGENTS.md', () => kept.filter((line) => !line.startsWith(marker)).join(''));
      const result = await runUpdate(dir, ['--check', '--json'], NEXT);
      expect(reportOf(result.stdout).conflicts).toEqual(['AGENTS.md']);
      expect(result.code).toBe(2);
    },
  );
});

describe('the advice on a conflict and the /resolve skill', () => {
  it.each(['markers', 'rej'])('names the skill once for %s, on this run and on later ones', async (style) => {
    const dir = await initialised();
    onKitLine(dir);
    for (const args of [['--yes'], ['--yes'], ['--check']]) {
      const { code, stdout } = await runUpdate(dir, [...args, '--conflict', style], NEXT);
      expect(code).toBe(2);
      expect(stdout.split(ADVICE)).toHaveLength(2);
    }
  });

  it("names the plugin's command where the plugin brings the skills", async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--skills', 'plugin'])).code).toBe(0);
    onKitLine(dir);
    const { code, stdout } = await runUpdate(dir, ['--yes'], NEXT);
    expect(code).toBe(2);
    expect(stdout).toContain('by hand or with /acmekit:resolve in Claude Code');
  });

  it.each([
    ['the module is left out', ['--modules', '-resolve'], () => undefined],
    [
      'the module is left out and the plugin brings the skills',
      ['--modules', '-resolve', '--skills', 'plugin'],
      () => undefined,
    ],
    [
      'the user deleted the skill',
      [],
      (file: string) => {
        unlinkSync(file);
      },
    ],
  ] as const)('does not name it where %s', async (_name, args, change) => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', ...args])).code).toBe(0);
    change(path.join(dir, SKILL));
    onKitLine(dir);
    for (const flag of ['--yes', '--check']) {
      const { code, stdout } = await runUpdate(dir, [flag], NEXT);
      expect(code).toBe(2);
      expect(stdout).toContain('Keep what you want of each conflict');
      expect(stdout).not.toContain('/resolve');
    }
  });

  it("does not name it where /resolve is the user's own skill", async () => {
    const { dir } = fixtureCopy('ts-app');
    mkdirSync(path.join(dir, path.dirname(SKILL)), { recursive: true });
    writeFileSync(path.join(dir, SKILL), '---\nname: resolve\n---\n\nClose the ticket.\n');
    expect((await runInit(dir, ['--yes'])).code).toBe(2);
    onKitLine(dir);
    const { stdout } = await runUpdate(dir, ['--yes'], NEXT);
    expect(stdout).toContain('Keep what you want of each conflict');
    expect(stdout).not.toContain('/resolve in Claude Code');
  });
});
