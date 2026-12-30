import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { reportSchema } from '../src/core/report-schema.js';
import { REPO_ROOT, runScript, tempDir } from './helpers.js';

const SCRIPT = 'scripts/build-schemas.mjs';
const GENERATED = [
  'schema/config.schema.json',
  'schema/lock.schema.json',
  'schema/module.schema.json',
  'schema/report.schema.json',
];

describe('build-schemas', () => {
  it('finds the committed schemas current', () => {
    const result = runScript(SCRIPT, { args: ['--check', REPO_ROOT] });
    expect(result.stderr).not.toContain('build-schemas:');
    expect(result.status).toBe(0);
  });

  it('writes every schema, and the check then passes', () => {
    const root = tempDir();
    expect(runScript(SCRIPT, { args: [root] }).status).toBe(0);
    for (const file of GENERATED) {
      expect(readFileSync(path.join(root, file), 'utf8')).toBe(
        readFileSync(path.join(REPO_ROOT, file), 'utf8'),
      );
    }
    expect(runScript(SCRIPT, { args: ['--check', root] }).status).toBe(0);
  });

  it('fails the check when a schema is missing, naming the fix', () => {
    const result = runScript(SCRIPT, { args: ['--check', tempDir()] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'schema/config.schema.json, schema/lock.schema.json, schema/module.schema.json, schema/report.schema.json differ from the zod schemas in src/core',
    );
    expect(result.stderr).toContain('Run npm run schema and commit schema/.');
  });

  it('fails the check when a schema was edited by hand', () => {
    const root = tempDir();
    runScript(SCRIPT, { args: [root] });
    const file = path.join(root, 'schema/module.schema.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"Module manifest"', '"Edited"'));
    expect(runScript(SCRIPT, { args: ['--check', root] }).status).toBe(1);
  });

  it('rejects an unknown option with usage', () => {
    const result = runScript(SCRIPT, { args: ['--write'] });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Usage: node scripts/build-schemas.mjs');
  });
});

describe('the command report schema (#40, #41, #42)', () => {
  const update = {
    reportVersion: 2,
    command: 'update',
    root: '/work/app',
    dryRun: false,
    check: false,
    restore: null,
    kit: { from: '1.0.0', to: '1.1.0' },
    preset: 'medium',
    stack: ['ts'],
    modules: ['base', 'safety'],
    newModules: [{ id: 'safety', description: 'Guard hooks.' }],
    dropped: [{ id: 'stop-check', reason: 'the medium preset leaves it out' }],
    plan: [
      {
        path: 'AGENTS.md',
        group: 'modify',
        ops: [
          {
            kind: 'replaceBlock',
            path: 'AGENTS.md',
            entry: 'agent-rules',
            reason: 'unchanged since the kit wrote it',
          },
        ],
      },
    ],
    config: { path: '.acmekit/config.json', changed: false },
    sidecars: ['AGENTS.md.acmekit-new'],
    conflicts: ['CLAUDE.md'],
    warnings: [],
    applied: { changed: true, backup: '.acmekit/local/backup/run', warnings: [] },
    nextSteps: ['Commit AGENTS.md.acmekit-new with .acmekit/lock.json.'],
    exitCode: 2,
  };
  const uninstall = {
    reportVersion: 2,
    command: 'uninstall',
    root: '/work/app',
    dryRun: true,
    force: false,
    plan: [],
    kept: [{ path: 'CLAUDE.md', entry: 'claude-code', reason: 'the user changed it' }],
    applied: null,
    exitCode: 0,
  };

  const finding: DoctorFinding = {
    id: 'MEM-01',
    severity: 'error',
    file: 'CLAUDE.md',
    line: 12,
    problem: '@docs/style.md names a file that does not exist',
    why: 'every session runs without it',
    fix: 'delete the line',
    local: false,
  };
  const doctor = {
    reportVersion: 2,
    command: 'doctor',
    root: '/work/app',
    mode: 'audit',
    strict: false,
    kit: { lock: null, running: '1.1.0' },
    grammar: '2.1.295',
    score: { version: 1, value: 80, partial: false },
    findings: [finding, { ...finding, id: 'node', file: null, line: null }],
    exitCode: 1,
  };

  it('accepts a doctor report, with findings in a file and about the machine', () => {
    expect(z.safeParse(reportSchema, doctor).success).toBe(true);
    expect(z.safeParse(reportSchema, { ...doctor, findings: [], exitCode: 0 }).success).toBe(true);
  });

  it('accepts an update and an uninstall report', () => {
    expect(z.safeParse(reportSchema, update).success).toBe(true);
    expect(z.safeParse(reportSchema, uninstall).success).toBe(true);
  });

  it.each([update, uninstall, doctor])(
    'refuses a $command report without its version or of another',
    (report) => {
      expect(z.safeParse(reportSchema, { ...report, reportVersion: undefined }).success).toBe(false);
      expect(z.safeParse(reportSchema, { ...report, reportVersion: 3 }).success).toBe(false);
    },
  );

  it.each([
    ['another command', { ...uninstall, command: 'remove' }],
    ['a field of the other command', { ...uninstall, check: false }],
    [
      'an operation kind the planner has not',
      { ...update, plan: [{ path: 'x', group: 'skip', ops: [{ kind: 'move', path: 'x', reason: 'r' }] }] },
    ],
    ['an exit code no command gives', { ...update, exitCode: 3 }],
    ['a missing field', { ...update, warnings: undefined }],
    ['an exit code doctor never gives', { ...doctor, exitCode: 2 }],
    ['a mode doctor has not', { ...doctor, mode: 'fix' }],
    ['a severity doctor has not', { ...doctor, findings: [{ ...finding, severity: 'fatal' }] }],
    ['a line before the first', { ...doctor, findings: [{ ...finding, line: 0 }] }],
  ])('refuses %s', (_name, report) => {
    expect(z.safeParse(reportSchema, report).success).toBe(false);
  });
});
