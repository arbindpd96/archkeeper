import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { existingClaudeSetup, runInit, runUpdate } from './init-helpers.js';
import { edit, NEXT, read } from './update-helpers.js';
import { onKitLine } from './update-merge-paths.js';

const MATCHES = 'Nothing to change: the project already matches the plan.\n';
const EXAMPLE = '\n```text\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> branch\n```\n';

async function conflicted(dir: string, args: readonly string[] = []): Promise<string> {
  await runInit(dir, ['--yes']);
  onKitLine(dir);
  expect((await runUpdate(dir, ['--yes', ...args], NEXT)).code).toBe(2);
  return dir;
}

/** What `update --check` says of the conflict that waits, with init's words in front. */
async function wordsOfCheck(dir: string): Promise<string> {
  const { stdout } = await runUpdate(dir, ['--check'], NEXT);
  const start = stdout.indexOf('Check: nothing to change, but 1 file holds');
  expect(start).toBeGreaterThan(-1);
  return stdout.slice(start).replace('Check: nothing', 'Nothing');
}

describe('init with nothing to change while a conflict of an update waits', () => {
  it.each([
    { style: 'markers', waits: 'AGENTS.md' },
    { style: 'rej', waits: 'AGENTS.md.rej' },
  ])('names $waits as update --check does, and exits 0', async ({ style, waits }) => {
    const dir = await conflicted(fixtureCopy('ts-app').dir, ['--conflict', style]);
    const before = read(dir, 'AGENTS.md');
    const { code, stdout } = await runInit(dir, ['--yes'], NEXT);
    expect(code).toBe(0);
    expect(stdout).toContain(await wordsOfCheck(dir));
    expect(stdout).toContain(`by hand or with /resolve in Claude Code:\n  ${waits}\n`);
    expect(stdout).not.toContain(MATCHES);
    expect(read(dir, 'AGENTS.md')).toBe(before);
  });

  it('names it beside a sidecar that waits, which still makes it exit 2', async () => {
    const dir = await conflicted(existingClaudeSetup());
    const { code, stdout } = await runInit(dir, ['--yes'], NEXT);
    expect(code).toBe(2);
    expect(stdout).toContain('Nothing to change, but sidecars still wait for review');
    expect(stdout).toContain(await wordsOfCheck(dir));
  });

  it('adds nothing to --json', async () => {
    const dir = await conflicted(fixtureCopy('ts-app').dir);
    const waiting = JSON.parse((await runInit(dir, ['--yes', '--json'], NEXT)).stdout) as object;
    edit(dir, 'AGENTS.md', (text) => text.replace(/^(?:<{7}|\|{7}|={7}|>{7}).*\n/gm, ''));
    const resolved = JSON.parse((await runInit(dir, ['--yes', '--json'], NEXT)).stdout) as object;
    expect(waiting).toEqual(resolved);
    expect(waiting).toMatchObject({ exitCode: 0, nextSteps: [] });
  });

  it('is quiet again once the conflict is settled', async () => {
    const marked = await conflicted(fixtureCopy('ts-app').dir);
    edit(marked, 'AGENTS.md', (text) => text.replace(/^(?:<{7}|\|{7}|={7}|>{7}).*\n/gm, ''));
    const rejected = await conflicted(fixtureCopy('ts-app').dir, ['--conflict', 'rej']);
    unlinkSync(path.join(rejected, 'AGENTS.md.rej'));
    for (const dir of [marked, rejected]) {
      expect((await runInit(dir, ['--yes'], NEXT)).stdout).toContain(MATCHES);
    }
  });

  it('takes an example of a conflict in a code block for none', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes']);
    edit(dir, 'AGENTS.md', (text) => text.replace('\n## Principles\n', `${EXAMPLE}\n## Principles\n`));
    expect((await runInit(dir, ['--yes'])).stdout).toContain(MATCHES);
  });
});
