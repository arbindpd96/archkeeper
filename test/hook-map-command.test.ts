import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { prepareLocalState } from '../src/hooks/runtime/state.js';
import { git, tempDir, tempRepo, writeFiles } from './helpers.js';
import { contextOf, injectedContext } from './hook-helpers.js';

const MAP = 'docs/architecture.md';
const ROWS = ['src/old', 'b', 'c', 'd', 'e'].map((name) => `| \`${name}/\` |         |`).join('\n');
const EMPTY_MAP = `## Layout\n\n| Path   | Purpose |\n| ------ | ------- |\n${ROWS}\n`;

const lockWith = (...skills: string[]): string =>
  JSON.stringify({
    files: Object.fromEntries(skills.map((name) => [`.claude/skills/${name}/SKILL.md`, { base: 'a1' }])),
  });

const OFFER = `${MAP} has no purposes yet: offer /map to fill them.`;
const LOCAL = `${BRAND.stateDir}/local`;

/** A project whose map has no purposes. */
function unfilled(files: Record<string, string> = {}): string {
  const dir = tempDir();
  const config = { [`${BRAND.stateDir}/config.json`]: '{"preset":"full"}' };
  writeFiles(dir, { ...config, [MAP]: EMPTY_MAP, ...files });
  return dir;
}

const offers = (dir: string, source = 'startup'): boolean => contextOf(dir, { source }).includes(OFFER);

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

describe('the offer to fill a map without purposes', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('comes in the first session, and in none after it', () => {
    const dir = unfilled();
    expect(['startup', 'startup', 'clear', 'resume'].map((source) => offers(dir, source))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('comes once too where setup has made the local folder before the first session', () => {
    const dir = unfilled();
    expect(prepareLocalState(dir)).toMatchObject({ written: true });
    expect([offers(dir), offers(dir)]).toEqual([true, false]);
  });

  it('never comes in a second worktree, where each session may have a new folder', () => {
    const dir = unfilled({ '.git': 'gitdir: ../main/.git/worktrees/b\n' });
    expect([offers(dir), offers(dir)]).toEqual([false, false]);
  });

  it('waits for the second session where the first one greets a newcomer', () => {
    vi.stubEnv('CI', '');
    vi.stubEnv('CLAUDE_CODE_REMOTE', '');
    const dir = unfilled({ 'AGENTS.md': '# Rules\n' });
    const first = contextOf(dir);
    expect(first).toContain('First session in this project on this computer');
    expect(first).not.toContain(OFFER);
    expect([offers(dir), offers(dir)]).toEqual([true, false]);
  });

  it('still comes after starts that could not make it', () => {
    const dir = unfilled();
    const config = `${BRAND.stateDir}/config.json`;
    expect(offers(dir, 'compact')).toBe(false);
    writeFiles(dir, {
      [config]: '{"preset":"full","options":{"feature-memory":{"staleAlerts":false}}}',
    });
    expect(offers(dir)).toBe(false);
    writeFiles(dir, { [config]: '{"preset":"full"}' });
    expect(offers(dir)).toBe(true);
  });

  it.each([
    ['its note', { [`${LOCAL}/.gitignore`]: '*\n', [`${LOCAL}/map-offered/a`]: '' }],
    ['the local folder', { [LOCAL]: 'a file' }],
  ])('never comes where %s cannot be written', (_what, files) => {
    const dir = unfilled(files);
    expect([offers(dir), offers(dir)]).toEqual([false, false]);
  });
});
