import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { installed, installRows, onlyFinding, SETTINGS } from './doctor-install-helpers.js';
import { runUpdate } from './init-helpers.js';
import { edit, read } from './update-helpers.js';

const COMMAND = new RegExp(`run npx ${BRAND.npmName} (update(?: --restore [^ ,;]+)?)`, 'g');

/** Runs each command a fix names, in its order, as a reader who follows it word for word would. */
async function follow(dir: string, fix: string): Promise<void> {
  const commands = [...fix.replace(/\.$/, '').matchAll(COMMAND)].map(([, command = '']) => command);
  expect(commands).not.toEqual([]);
  for (const command of commands) {
    const args = command.split(' ').slice(1);
    const ran = await runUpdate(dir, ['--yes', ...args], { brand: BRAND });
    expect([ran.code, command]).toEqual([0, command]);
  }
}

function scriptOf(guard: string): string {
  return `${BRAND.hookDir}/${guard}.mjs`;
}

function dropScript(dir: string, guard: string): void {
  rmSync(path.join(dir, scriptOf(guard)));
}

interface Group {
  readonly hooks: readonly { readonly args?: readonly string[] }[];
}

function dropRegistration(dir: string, guard: string): void {
  edit(dir, SETTINGS, (text) => {
    const settings = JSON.parse(text) as { hooks: { PreToolUse: Group[] } };
    const runs = ({ hooks }: Group): boolean =>
      hooks.some(({ args }) => args?.some((arg) => arg.endsWith(scriptOf(guard))) === true);
    const PreToolUse = settings.hooks.PreToolUse.filter((group) => !runs(group));
    return `${JSON.stringify({ ...settings, hooks: { ...settings.hooks, PreToolUse } }, null, 2)}\n`;
  });
}

const update = async (dir: string): Promise<void> => {
  expect((await runUpdate(dir, ['--yes'], { brand: BRAND })).code).toBe(0);
};

interface Loss {
  readonly what: string;
  readonly script: boolean;
  readonly registration: boolean;
}

const LOSSES: Loss[] = [
  { what: 'its script', script: true, registration: false },
  { what: 'its registration', script: false, registration: true },
  { what: 'both', script: true, registration: true },
];
const CASES = LOSSES.flatMap((loss) => [
  { ...loss, isUpdated: false },
  { ...loss, isUpdated: true },
]);

describe.each(['guard-bash', 'guard-secrets'])(
  'the fix for a project that lost %s (#42, ADR-0014)',
  (guard) => {
    it.each(CASES)('brings it back, registered: $what, update run: $isUpdated', async (loss) => {
      const dir = await installed();
      if (loss.script) dropScript(dir, guard);
      if (loss.registration) dropRegistration(dir, guard);
      if (loss.isUpdated) await update(dir);
      const id = loss.registration || loss.isUpdated ? 'INS-10' : 'INS-08';
      await follow(dir, onlyFinding(dir, id).fix);
      expect(existsSync(path.join(dir, scriptOf(guard)))).toBe(true);
      expect(read(dir, SETTINGS)).toContain(scriptOf(guard));
      expect(installRows(dir)).toEqual([]);
    });
  },
);

describe('the fix for a deny rule the settings lost', () => {
  it.each([false, true])('brings it back, with an update in between: %s', async (isUpdated) => {
    const dir = await installed();
    edit(dir, SETTINGS, (text) => text.replace('      "Bash(rm -rf:*)",\n', ''));
    if (isUpdated) await update(dir);
    await follow(dir, onlyFinding(dir, 'INS-10').fix);
    expect(read(dir, SETTINGS)).toContain('"Bash(rm -rf:*)"');
    expect(installRows(dir)).toEqual([]);
  });
});
