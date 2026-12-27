import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const HOOK = `${BRAND.hookDir}/guard.mjs`;
const HEALTHY = {
  printed: '1.2.0',
  failures: 0,
  error: 'npm error code ETARGET',
  initExit: 0,
  lock: { kit: { version: '1.2.0' }, files: { [HOOK]: {} }, blocks: { 'CLAUDE.md': {} } } as object,
  settings: {
    hooks: { Stop: [{ hooks: [{ command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${HOOK}`] }] }] },
  } as object,
  written: { 'CLAUDE.md': '@AGENTS.md\n', [HOOK]: 'process.exit(0);\n' } as Record<string, string>,
  secondPlan: 'skip',
};

// Stands in for npm-cli.js, so no test reaches the registry: it logs each call and acts as the package's bin.
const STAND_IN = `
const { appendFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const kit = JSON.parse(readFileSync(path.join(__dirname, 'kit.json'), 'utf8'));
const args = process.argv.slice(2);
appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
const tries = readFileSync(path.join(__dirname, 'calls.log'), 'utf8').split('\\n').length - 1;
if (args.includes('--version') && tries <= kit.failures) {
  console.error(kit.error);
  process.exitCode = 1;
} else if (args.includes('--version')) console.log(kit.printed);
else if (args.includes('--json')) {
  console.log(JSON.stringify({ plan: [{ path: 'CLAUDE.md', ops: [{ kind: kit.secondPlan }] }] }));
} else {
  for (const [file, text] of Object.entries(kit.files)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  if (kit.initExit !== 0) console.error('init broke');
  process.exitCode = kit.initExit;
}
`;

interface Call {
  readonly args: readonly string[];
  readonly cwd: string;
}

function smoke(
  broken: Partial<typeof HEALTHY> = {},
  args: string[] = ['1.2.0'],
): RunResult & { calls: Call[] } {
  const { lock, settings, written, ...kit } = { ...HEALTHY, ...broken };
  const files = {
    ...written,
    [`${BRAND.stateDir}/lock.json`]: JSON.stringify(lock),
    '.claude/settings.json': JSON.stringify(settings),
  };
  const dir = tempDir();
  writeFiles(dir, {
    'npm-cli.js': STAND_IN,
    'kit.json': JSON.stringify({ ...kit, files }),
    'calls.log': '',
  });
  const env = { npm_execpath: path.join(dir, 'npm-cli.js') };
  const result = runScript('scripts/registry-smoke.mjs', { args, env });
  const log = readFileSync(path.join(dir, 'calls.log'), 'utf8').split('\n').filter(Boolean);
  return { ...result, calls: log.map((line) => JSON.parse(line) as Call) };
}

describe('registry-smoke', () => {
  it('runs init --yes at the exact version from npm on each example, under a space and an accent', () => {
    const result = smoke();
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const inits = result.calls.filter(({ args }) => args.slice(-2).join(' ') === 'init --yes');
    expect(inits.map(({ cwd }) => path.basename(cwd))).toEqual(['ts-app', 'py-app', 'mixed']);
    for (const { args, cwd } of inits) {
      expect(path.basename(path.dirname(cwd)).normalize('NFC')).toBe('my project é');
      expect(args).toContain(`${BRAND.npmName}@1.2.0`);
      expect(args).toContain('https://registry.npmjs.org/');
    }
  });

  it.each(['ETARGET', 'E404'])('waits while npm answers %s, then runs offline on that download', (code) => {
    const result = smoke({ failures: 2, error: `npm error code ${code}` }, ['1.2.0', '--retry-ms', '0']);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('yet (try 2 of 13)');
    const offline = result.calls.map(({ args }) => args.includes('--offline'));
    expect(offline).toEqual([false, false, false, ...Array.from({ length: 6 }, () => true)]);
  });

  it('asks for a re-run, not a rollback, when npm never lists the version', () => {
    const result = smoke({ failures: 99 }, ['1.2.0', '--retry-ms', '0']);
    expect(result.status).toBe(1);
    expect(result.calls).toHaveLength(13);
    expect(result.stderr).toContain('Re-run the failed jobs later.');
    expect(result.stderr).not.toContain('Rollback');
  });

  it('fails at once on any other npm error', () => {
    const result = smoke({ failures: 99, error: 'npm error code EINTEGRITY' }, ['1.2.0', '--retry-ms', '0']);
    expect(result.status).toBe(1);
    expect(result.calls).toHaveLength(1);
    expect(result.stderr).toContain('EINTEGRITY');
    expect(result.stderr).toContain('see Rollback');
  });

  it('runs another package when one is given', () => {
    const { calls, status } = smoke({}, ['1.2.0', '--package', './kit.tgz']);
    expect(status).toBe(0);
    expect(calls.every(({ args }) => args.includes('./kit.tgz'))).toBe(true);
  });

  it.each<[string, Partial<typeof HEALTHY>, string]>([
    ['another version runs', { printed: '1.1.0' }, 'printed 1.1.0, not 1.2.0'],
    ['init fails', { initExit: 1 }, 'init broke'],
    [
      'the lock names another version',
      { lock: { kit: { version: '1.1.0' } } },
      'the lock names version 1.1.0',
    ],
    ['the lock is empty', { lock: { kit: { version: '1.2.0' } } }, 'the lock lists no files'],
    ['a file is missing', { written: { [HOOK]: '' } }, 'init did not write CLAUDE.md'],
    ['no hook is registered', { settings: {} }, 'settings.json registers no hook'],
    [
      'a hook does not run',
      { written: { ...HEALTHY.written, [HOOK]: "import './gone.mjs';\n" } },
      '--self-test exited 1',
    ],
    ['a second init plans a change', { secondPlan: 'update' }, 'a second init would change CLAUDE.md'],
  ])('fails when %s', (_name, broken, problem) => {
    const result = smoke(broken);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(problem);
  });

  it.each([[[]], [['1.2.0', 'extra']], [['--tag', 'next']], [['1.2.0', '--retry-ms', 'soon']]])(
    'rejects %j with usage',
    (args) => {
      const result = smoke({}, args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('Usage: node scripts/registry-smoke.mjs <version>');
    },
  );
});
