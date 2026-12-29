import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPORT_VERSION } from '../src/core/report-version.js';
import { fixtureCopy, REPO_ROOT, tempDir } from './helpers.js';
import { existingClaudeSetup, runInit } from './init-helpers.js';

/** Every field in `value` as a line of its path and type, array elements together under `[]`. */
function fields(value: unknown, at: string): string[] {
  if (Array.isArray(value)) return [`${at}: array`, ...value.flatMap((item) => fields(item, `${at}[]`))];
  if (value === null) return [`${at}: null`];
  if (typeof value !== 'object') return [`${at}: ${typeof value}`];
  return Object.entries(value).flatMap(([key, item]) => fields(item, `${at}.${key}`));
}

/** The fields init's report has over runs that fill its lists: agents, tools, a sidecar, a dropped module, both stacks. */
async function initFields(): Promise<string[]> {
  const agents = ['--agents', 'codex,cursor,copilot,gemini'];
  const runs = [
    await runInit(existingClaudeSetup(), ['--json', '--yes', ...agents]),
    await runInit(fixtureCopy('ts-app').dir, ['--json', '--yes', '--with', 'superpowers,speckit']),
    await runInit(fixtureCopy('mixed').dir, ['--json', '--dry-run', '--preset', 'small']),
    await runInit(tempDir(), ['--json', '--dry-run', '--preset', 'full']),
  ];
  return [...new Set(runs.flatMap(({ stdout }) => fields(JSON.parse(stdout), 'init')))].sort();
}

/** A hash of the schema the other reports follow, without the texts that only explain it. */
function schemaHash(): string {
  const schema: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'schema/report.schema.json'), 'utf8'));
  const isText = (key: string, value: unknown): boolean =>
    (key === 'title' || key === 'description') && typeof value === 'string';
  const rules = JSON.stringify(schema, (key, value: unknown) => (isText(key, value) ? undefined : value));
  return createHash('sha256').update(rules).digest('hex');
}

describe('the --json report formats', () => {
  // A release fixes the file of its version: a later change raises REPORT_VERSION, which starts a new file.
  it('are the ones recorded for this reportVersion, so a change needs a raise', async () => {
    const formats = [`schema/report.schema.json: sha256 ${schemaHash()}`, ...(await initFields())];
    await expect(`${formats.join('\n')}\n`).toMatchFileSnapshot(
      `__snapshots__/report-format/v${String(REPORT_VERSION)}.txt`,
    );
  });
});
