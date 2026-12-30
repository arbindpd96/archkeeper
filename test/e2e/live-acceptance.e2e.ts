import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { fakeBin, realTemp, REPO_ROOT, runScript, writeFiles } from '../helpers.js';
import { BRANCH, prepareSitting, runKit, SCRIPT } from './live-sitting.js';

const PLUGIN = `${BRAND.pluginName}@${BRAND.pluginName}`;

const kit = (project: string, ...args: string[]): number | null => runKit(project, ...args).status;

/** A PATH on which `claude` answers every command with `listed`. */
function claudeThatLists(...listed: object[]): NodeJS.ProcessEnv {
  const claude = fakeBin('claude', `#!/bin/sh\necho '${JSON.stringify(listed)}'\n`);
  return { PATH: `${claude}${path.delimiter}${process.env.PATH ?? ''}` };
}

/** The boxes that `--finish` leaves blank. */
function blankAfter(project: string, env: NodeJS.ProcessEnv): string[] {
  const { stdout } = runScript(SCRIPT, { args: ['--finish', path.dirname(project)], env });
  expect(stdout).toContain('hooks');
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('- [ ]'))
    .map((line) => line.slice(6));
}

// Windows starts no program without an extension, such as the stand-in for claude, and the sitting is done on a Mac.
const itWithClaude = it.skipIf(process.platform === 'win32');

describe('live-acceptance (#44)', () => {
  it('prepares a project that waits for its update, and the clone of one that offers the plugin', () => {
    const { list, design, teammate } = prepareSitting();
    expect(readFileSync(path.join(path.dirname(design), 'sitting.txt'), 'utf8')).toBe(list);
    expect(kit(design, 'update', '--check')).toBe(1);
    const settings: unknown = JSON.parse(readFileSync(path.join(teammate, '.claude/settings.json'), 'utf8'));
    expect(settings).toMatchObject({
      extraKnownMarketplaces: { [BRAND.pluginName]: { source: { source: 'github', ref: BRANCH } } },
      enabledPlugins: { [PLUGIN]: true },
    });
    const { scripts } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(list.includes('npm run live-permissions')).toBe('live-permissions' in scripts);
  });

  it('says after every line to type what must appear', () => {
    const lines = prepareSitting().list.split('\n');
    const typed = lines.flatMap((line, index) => (/^ {2}\S/.test(line) ? [index] : []));
    expect(typed.length).toBeGreaterThan(15);
    const silent = typed.filter((index) => {
      const next = lines.findIndex((line, at) => at > index && !line.startsWith('      '));
      return !lines.slice(index + 1, next).some((line) => line.includes('You see'));
    });
    expect(silent.map((index) => lines[index])).toEqual([]);
  });

  itWithClaude(
    'finishes with a blank box for each step nobody did, and with none after a whole sitting',
    () => {
      const { list, design, teammate } = prepareSitting();
      expect(blankAfter(design, claudeThatLists({ id: PLUGIN, enabled: true, projectPath: design }))).toEqual(
        [
          'nothing of the update still waits',
          'the design module brought its hook',
          '/sync-design brought the new colour into the table',
          'Claude wrote the style sheet for the hook to read',
          'the teammate has the plugin installed',
          'the tester wrote a test',
        ],
      );
      expect(kit(design, 'update', '--yes')).toBe(0);
      expect(kit(design, 'modules', 'enable', 'design-system', '--yes')).toBe(0);
      expect(list).toContain('You see: color.brand and space.small are new');
      const plan = runKit(design, 'tokens', 'import', 'design-export.json', '--dry-run').stdout;
      expect(plan).toContain('Added (2):\n  color.brand\n  space.small\n');
      expect(plan).not.toMatch(/^(?:Changed|Kept)/m);
      expect(kit(design, 'tokens', 'import', 'design-export.json', '--yes')).toBe(0);
      writeFiles(design, { 'src/button.css': '.button {\n  background: #3366ff;\n}\n' });
      writeFiles(teammate, { 'test/join.test.ts': 'expect(mayJoin(18)).toBe(true);\n' });
      const installed = claudeThatLists({ id: PLUGIN, enabled: true, projectPath: teammate });
      expect(blankAfter(design, installed)).toEqual([]);
      writeFiles(teammate, { 'src/join.ts': 'export const mayJoin = (age: number) => age >= 18;\n' });
      expect(blankAfter(design, installed)).toEqual(['the agents left the code as it was']);
    },
  );

  it('refuses a folder it did not prepare', () => {
    const result = runScript(SCRIPT, { args: ['--finish', realTemp()] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is not a folder this script prepared');
  });

  it.each([[['--plugin-ref']], [['--plugin-ref', '--x']], [['--other']]])('refuses %j', (args) => {
    expect(runScript(SCRIPT, { args })).toMatchObject({ status: 2, stdout: '' });
  });

  itWithClaude('stops where Claude Code knows the marketplace already', () => {
    const result = runScript(SCRIPT, { env: claudeThatLists({ name: BRAND.pluginName }) });
    expect(result).toMatchObject({ status: 1, stdout: '' });
    expect(result.stderr).toContain(`marketplace remove ${BRAND.pluginName}`);
  });
});
