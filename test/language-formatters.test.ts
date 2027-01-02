import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { detectStack } from '../src/core/detect.js';
import { detectedTools, formatTools } from '../src/core/format-tools.js';
import { LANGUAGE_FILES } from '../src/core/language-files.js';
import { TOOL_JOBS } from '../src/core/stack-profile.js';
import { jobsFor } from '../src/hooks/runtime/format/jobs.js';
import { packageJson, viewOf } from './command-roots.js';
import { edit, FORMAT, logged, messageOf, nodeTool, project, standIn } from './format-on-edit-helpers.js';
import { fakeBin, stubEnv, tempDir, writeFiles } from './helpers.js';
import { runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const onWindows = process.platform === 'win32';
const GO_MOD = 'module example.com/app\n';
const PRETTIER = packageJson([], { devDependencies: { prettier: '^3.0.0' } });

const toolsIn = (files: Readonly<Record<string, string>>): object => {
  const profile = detectStack(viewOf(files));
  return formatTools(profile, profile.stack);
};

/** Puts a stand-in gofmt first on PATH and returns the path of its argument log. */
function gofmt(act: string): string {
  const folder = fakeBin('gofmt', `#!/usr/bin/env node\n${standIn(act)}`);
  stubEnv('PATH', [folder, process.env.PATH ?? ''].join(path.delimiter));
  return path.join(realpathSync.native(folder), 'gofmt.log');
}

describe('the formatter of a language file', () => {
  it('is found beside the file that proves its language, and not without it', () => {
    expect(toolsIn({ 'go.mod': GO_MOD })).toEqual({ formatters: ['gofmt'], linters: [] });
    expect(toolsIn({ 'main.go': 'package main\n' })).toEqual({ formatters: [], linters: [] });
    expect(toolsIn({ 'tools/go.mod': GO_MOD })).toEqual({ formatters: [], linters: [] });
  });

  it('stands beside prettier, and counts whatever stack is in effect', () => {
    const files = { 'go.mod': GO_MOD, 'package.json': PRETTIER };
    expect(toolsIn(files)).toEqual({ formatters: ['prettier', 'gofmt'], linters: [] });
    expect(detectedTools(detectStack(viewOf(files)), [])).toEqual(['gofmt']);
  });

  it('is the only one for each ending it takes', () => {
    const own = Object.values(LANGUAGE_FILES).flatMap(({ formatter }) => formatter ?? []);
    const formatters = [...TOOL_JOBS.formatters, ...own.map(({ program }) => program)];
    const settings = { formatters, linters: [...TOOL_JOBS.linters], commands: [] };
    for (const extension of own.flatMap(({ takes }) => takes)) {
      expect(jobsFor({ file: '', relative: '', extension }, settings, '')).toHaveLength(1);
    }
  });
});

describe('setup in a Go project', () => {
  const recordedIn = (dir: string): unknown => {
    const text = readFileSync(path.join(dir, TEST_BRAND.stateDir, 'config.json'), 'utf8');
    return (JSON.parse(text) as { options?: Record<string, unknown> }).options?.['format-on-edit'];
  };

  it('turns format on edit on with gofmt, and plans no change a second time', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'go.mod': GO_MOD, 'main.go': 'package main\n' });
    const result = await runInit(dir, ['--yes', '--preset', 'medium']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('format: gofmt');
    expect(recordedIn(dir)).toEqual({ formatters: ['gofmt'], linters: [] });
    expect(readFileSync(path.join(dir, '.claude/settings.json'), 'utf8')).toContain('format-on-edit.mjs');
    const again = JSON.parse((await runInit(dir, ['--json'])).stdout) as {
      plan: { ops: { kind: string }[] }[];
    };
    expect(again.plan.flatMap(({ ops }) => ops).filter(({ kind }) => kind !== 'skip')).toEqual([]);
  });

  it('warns of tools that came with the project only where one of them could run', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'go.mod': GO_MOD, 'package.json': '{}', 'node_modules/x/index.js': '' });
    const args = ['--yes', '--dry-run', '--preset', 'medium'];
    const shipped = { shipped: ['node_modules'] };
    expect((await runInit(dir, args, shipped)).stderr).not.toContain('git tracks files in');
    writeFiles(dir, { 'package.json': PRETTIER });
    expect((await runInit(dir, args, shipped)).stderr).toContain('git tracks files in node_modules/');
  });
});

describe('format on edit of a .go file', () => {
  it.skipIf(onWindows)('runs gofmt from PATH on that file alone, and says nothing', () => {
    const log = gofmt(FORMAT);
    const dir = project({ formatters: ['prettier', 'gofmt'], linters: [] });
    const prettier = nodeTool(dir, 'prettier', '');
    writeFiles(dir, { 'cmd/main.go': 'x := 1 ;\n', 'page.ts': 'export {};\n' });
    expect(edit(dir, 'cmd/main.go')).toEqual({ kind: 'done' });
    expect(edit(dir, 'page.ts')).toEqual({ kind: 'done' });
    expect(readFileSync(path.join(dir, 'cmd/main.go'), 'utf8')).toBe('x := 1;\n');
    expect(logged(log)).toEqual([['-w', path.join(dir, 'cmd', 'main.go')]]);
    expect(logged(prettier)).toHaveLength(1);
  });

  it.skipIf(onWindows)("starts a version manager's script for gofmt in its own folder", () => {
    const log = gofmt('fs.writeFileSync(file, process.cwd());');
    const dir = project({ formatters: ['gofmt'], linters: [] });
    writeFiles(dir, { 'main.go': 'package main\n' });
    expect(edit(dir, 'main.go')).toEqual({ kind: 'done' });
    expect(readFileSync(path.join(dir, 'main.go'), 'utf8')).toBe(path.dirname(log));
  });

  it.skipIf(onWindows)('notes a file that gofmt cannot read, and leaves it to Claude as it is', () => {
    gofmt("console.error('main.go:1:1: expected package');\nprocess.exit(2);");
    const dir = project({ formatters: ['gofmt'], linters: [] });
    writeFiles(dir, { 'main.go': 'func {\n' });
    expect(edit(dir, 'main.go')).toEqual({ kind: 'done', note: 'format-on-edit: gofmt exited 2' });
    expect(readFileSync(path.join(dir, 'main.go'), 'utf8')).toBe('func {\n');
  });

  it('never runs a gofmt that the project brings, and hints once that there is none', () => {
    const dir = project({ formatters: ['gofmt'], linters: [] });
    writeFiles(dir, {
      'main.go': 'package main\n',
      'bin/gofmt': '',
      'bin/gofmt.exe': '',
      '.venv/bin/gofmt': '',
    });
    writeFiles(dir, { 'node_modules/gofmt/package.json': '{"bin":"./x.js"}', 'node_modules/gofmt/x.js': '' });
    stubEnv('PATH', path.join(dir, 'bin'));
    expect(messageOf(edit(dir, 'main.go'))).toContain(
      `"gofmt" from formatters in ${BRAND.stateDir}/config.json: not found in PATH`,
    );
    expect(edit(dir, 'main.go')).toEqual({ kind: 'done' });
  });
});
