import { renameSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jsonLine } from '../src/cli/output.js';
import { fixtureCopy } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { reportOf, uninstallReportOf } from './update-helpers.js';

const TAG = String.fromCodePoint(0xe0067);

describe('jsonLine (#40, #41)', () => {
  it('writes both code units of a character past U+FFFF, so the line parses back to the same string', () => {
    const line = jsonLine({ root: `app${TAG}\u202e` });
    expect(line).toBe('{"root":"app\\udb40\\udc67\\u202e"}\n');
    expect(JSON.parse(line)).toEqual({ root: `app${TAG}\u202e` });
  });
});

describe('--json reports name a root holding a tag character exactly (#40, #41)', () => {
  it('prints the root of init, update and uninstall as it is, checked against the report schema', async () => {
    const { dir: plain } = fixtureCopy('ts-app');
    const dir = `${plain}${TAG}`;
    renameSync(plain, dir);
    const init = await runInit(dir, ['--yes', '--json']);
    expect((JSON.parse(init.stdout) as { root: string }).root).toBe(dir);
    expect(reportOf((await runUpdate(dir, ['--json', '--dry-run'])).stdout).root).toBe(dir);
    expect(uninstallReportOf((await runUninstall(dir, ['--json', '--dry-run'])).stdout).root).toBe(dir);
  });
});
