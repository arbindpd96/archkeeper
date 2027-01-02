import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { git, tempDir, tempRepo } from './helpers.js';
import { injectedContext } from './hook-helpers.js';

const MAP = 'docs/architecture.md';
const ROWS = ['src/old', 'b', 'c', 'd', 'e'].map((name) => `| \`${name}/\` |         |`).join('\n');
const EMPTY_MAP = `## Layout\n\n| Path   | Purpose |\n| ------ | ------- |\n${ROWS}\n`;

const lockWith = (...skills: string[]): string =>
  JSON.stringify({
    files: Object.fromEntries(skills.map((name) => [`.claude/skills/${name}/SKILL.md`, { base: 'a1' }])),
  });

/** What a session hears where the map has no purposes and names a folder that is gone. */
function heard(lock: string): string {
  const projectDir = tempRepo({
    [`${BRAND.stateDir}/config.json`]: '{"preset":"full"}',
    [`${BRAND.stateDir}/lock.json`]: lock,
    [MAP]: EMPTY_MAP,
    'src/old/a.ts': '',
    'b/a.ts': '',
  });
  git(projectDir, 'rm', '-q', '--', 'src/old/a.ts');
  git(projectDir, 'commit', '-q', '-m', 'remove');
  const payload = { source: 'startup' };
  return injectedContext(sessionStart.answer({ payload }, { projectDir, home: tempDir() }));
}

describe('session-start and the command for the map', () => {
  it.each(['map', 'update-map'])('offers /%s where the lock has that skill', (name) => {
    const context = heard(lockWith('start', name));
    expect(context).toContain(`${MAP} has no purposes yet: offer /${name} to fill them.`);
    expect(context).toContain(`${MAP} still names \`src/old\`, now deleted; offer /${name}.`);
  });

  it('offers none where the skill is gone, and still says what is out of date', () => {
    const context = heard(lockWith('start'));
    expect(context).toContain(`${MAP} still names \`src/old\`, now deleted.`);
    expect(context).not.toContain('no purposes yet');
    expect(context).not.toMatch(/\/(?:update-)?map\b/);
  });
});
