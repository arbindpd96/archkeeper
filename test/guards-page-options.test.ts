import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { builtDecision } from './built-guard.js';
import { exists, read, REPO_ROOT, tempDir, writeFiles } from './helpers.js';
import { initialisedProject, KIT, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const PAGE = readFileSync(path.join(REPO_ROOT, 'docs/guards.md'), 'utf8');
const SETTINGS = '.claude/settings.json';
const safety = KIT.modules.get('safety')?.manifest;
const permissions = KIT.modules.get('permissions')?.manifest;

const configWith = (options: object): string =>
  JSON.stringify({ version: 1, preset: 'small', options: { safety: options } });

/** The commands that the built guard-bash answers otherwise, in a project whose config has these options. */
function others(options: object, verdict: string, commands: readonly string[]): string[] {
  const project = tempDir();
  writeFiles(project, { [`${BRAND.stateDir}/config.json`]: configWith(options) });
  return commands.filter((command) => {
    const call = { tool: 'Bash', input: { command } };
    return builtDecision('guard-bash', call, { project, home: tempDir() }) !== verdict;
  });
}

const TRAILER = 'git commit -m "x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"';
const CHECKS = { checkCommands: ['npm run test'], checkFolders: ['packages/api'] };

// Each option that guard-bash reads: what it refuses or asks about with the option, and what stays as it was.
const PLAYED: Readonly<Record<string, readonly (readonly [options: object, string, readonly string[]])[]>> = {
  blockAiAttribution: [
    [{}, 'allow', [TRAILER]],
    [
      { blockAiAttribution: true },
      'deny',
      [TRAILER, 'gh pr create --body "Generated with [Claude Code](x)"'],
    ],
    [{ blockAiAttribution: true }, 'allow', ['git commit -m "x"']],
  ],
  blockNoVerify: [
    [{}, 'allow', ['git commit --no-verify -m x', 'HUSKY=0 git commit -m x']],
    [
      { blockNoVerify: true },
      'deny',
      ['git commit --no-verify -m x', 'HUSKY=0 git commit -m x', 'git config core.hooksPath x'],
    ],
  ],
  denyCommands: [
    [
      { denyCommands: ['terraform destroy'] },
      'deny',
      [
        'terraform destroy',
        'terraform -chdir=a destroy',
        'sudo terraform destroy',
        'ls && terraform destroy',
      ],
    ],
    [{ denyCommands: ['terraform destroy'] }, 'allow', ['terraform plan']],
  ],
  checkCommands: [
    [CHECKS, 'allow', ['npm run test']],
    [CHECKS, 'ask', ['cd .. && npm run test', 'echo a | xargs npm run test', 'A=1 npm run test']],
  ],
  checkFolders: [
    [CHECKS, 'allow', ['cd packages/api && npm run test']],
    [CHECKS, 'ask', ['cd packages/web && npm run test']],
  ],
};

describe('the options of docs/guards.md do what its table says', () => {
  const section = PAGE.split('\n## Options\n')[1]?.split('\n## ')[0] ?? '';
  const rows = [...section.matchAll(/^\| `(\w+)` +\| /gm)].map(([, name = '']) => name);

  it('names each option of the part, and nothing else', () => {
    expect([...rows].sort()).toEqual(Object.keys(safety?.options ?? {}).sort());
    expect(rows.filter((name) => name !== 'optOut')).toEqual(Object.keys(PLAYED));
  });

  it.each(Object.entries(PLAYED))('%s, by the built guard', (_name, plays) => {
    for (const [options, verdict, commands] of plays) {
      expect(others(options, verdict, commands), verdict).toEqual([]);
    }
  });

  it('optOut leaves out a rule and a guard after an update', async () => {
    const dir = await initialisedProject({ args: ['--preset', 'small'] });
    const guard = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
    expect([exists(dir, guard), read(dir, SETTINGS).includes('Bash(rm -rf:*)')]).toEqual([true, true]);
    const config = configWith({ optOut: ['Bash(rm -rf:*)', 'guard-bash'] });
    writeFiles(dir, { [`${TEST_BRAND.stateDir}/config.json`]: config });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect([exists(dir, guard), read(dir, SETTINGS).includes('Bash(rm -rf:*)')]).toEqual([false, false]);
  });

  it('asks before every command it does not deny while the options are not usable', () => {
    expect(PAGE).toContain('guard-bash asks before every command it does not deny and names the config');
    const many = Array.from({ length: 501 }, (_, at) => `tool-${String(at)}`);
    const broken = [
      { blockNoVerify: 'yes' },
      ...[[''], ['a'.repeat(201)], many].map((denyCommands) => ({ denyCommands })),
    ];
    for (const options of broken) {
      expect(others(options, 'ask', ['npm test'])).toEqual([]);
      expect(others(options, 'deny', ['rm -rf ~'])).toEqual([]);
    }
  });
});

describe('the fixed rules of docs/guards.md are those the setup writes', () => {
  it('names each deny rule', () => {
    const [sentence = ''] = /^`settings\.json` gets .*$/m.exec(PAGE) ?? [];
    const named = [...sentence.matchAll(/`((?:Read|Bash)\([^`]+\))`/g)].map(([, rule]) => rule);
    expect(named).toEqual(safety?.permissions.deny);
    expect(PAGE).toContain('Six fixed rules');
    expect(named).toHaveLength(6);
  });

  it('counts the rules of strict', () => {
    expect(PAGE).toContain('Its fifteen rules');
    expect(permissions?.permissions.ask).toHaveLength(15);
  });
});
