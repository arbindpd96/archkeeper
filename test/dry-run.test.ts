import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { existingClaudeSetup, initialisedProject, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, edit, NEXT, SETTINGS } from './update-helpers.js';

const GUARD = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
const NOTHING_WRITTEN = '\n\nDry run: nothing was written.\n';

/** The files whose diffs `stdout` prints, in order, by the diff's second line, or its first for a deleted file. */
function shownIn(stdout: string): string[] {
  return [...stdout.matchAll(/^--- (.+)\n\+\+\+ (.+)$/gm)].map(([, before = '', after = '']) =>
    (after === '/dev/null' ? before : after).slice(2),
  );
}

describe('--dry-run a person can read', () => {
  it.each(['ts-app', 'py-app'])('prints fewer than 60 lines on a fresh %s', async (fixture) => {
    const { dir } = fixtureCopy(fixture);
    const before = projectText(dir);
    const { code, stdout } = await runInit(dir, ['--dry-run']);
    expect(code).toBe(0);
    expect(stdout.split('\n').length).toBeLessThan(60);
    expect(shownIn(stdout)).toEqual([]);
    const end = `\n\nWhat the new files hold is not shown. Add --verbose to read it.${NOTHING_WRITTEN}`;
    expect(stdout.endsWith(end)).toBe(true);
    expect(projectText(dir)).toBe(before);
  });

  it('shows what init changes in the files a project has', async () => {
    const { stdout } = await runInit(existingClaudeSetup(), ['--dry-run']);
    expect(shownIn(stdout).sort()).toEqual([SETTINGS, 'AGENTS.md', 'CLAUDE.md']);
    expect(stdout).toContain(' Never log card numbers.\n');
    expect(stdout.endsWith(NOTHING_WRITTEN)).toBe(true);
  });

  it.each([[[]], [['--verbose']]])('prints the plan of init after the last diff, with %j', async (more) => {
    const { stdout } = await runInit(existingClaudeSetup(), ['--dry-run', ...more]);
    const [diffs = '', plan = '', ...rest] = stdout.split('\n\nPreset: ');
    expect(rest).toEqual([]);
    expect(shownIn(diffs)).toContain('AGENTS.md');
    expect(shownIn(plan)).not.toContain('AGENTS.md');
    expect(plan).toContain('\nPlan:\n');
  });

  it('names a hook update changes, and prints its content only with --verbose', async () => {
    const dir = await initialisedProject();
    const { stdout } = await runUpdate(dir, ['--dry-run'], NEXT);
    expect(stdout).toContain(GUARD);
    expect(shownIn(stdout)).toContain('AGENTS.md');
    expect(shownIn(stdout)).not.toContain(GUARD);
    expect(stdout).not.toContain('+// v2');
    expect(stdout).toContain("\n\nWhat the kit's own files hold is not shown. Add --verbose to read it.\n");
    const verbose = await runUpdate(dir, ['--dry-run', '--verbose'], NEXT);
    expect(shownIn(verbose.stdout)).toEqual(expect.arrayContaining(['AGENTS.md', GUARD]));
    expect(verbose.stdout).toContain('\n+// v2\n');
    expect(verbose.stdout).not.toContain('not shown');
  });

  it('names new files and changed ones of the kit where an update leaves out both', async () => {
    const dir = await initialisedProject({ args: ['--parts=-knowledge'] });
    edit(dir, CONFIG, (text) => text.replace('"knowledge"', ''));
    const { stdout } = await runUpdate(dir, ['--dry-run'], NEXT);
    expect(stdout).toContain(
      "\n\nWhat the new files and the kit's own files hold is not shown. Add --verbose to read it.\n",
    );
  });

  it('leaves the line out when uninstall shows every file it edits', async () => {
    const dir = existingClaudeSetup();
    expect((await runInit(dir, ['--yes'])).code).toBe(2);
    const { stdout } = await runUninstall(dir, ['--dry-run']);
    expect(shownIn(stdout)).toContain('AGENTS.md');
    expect(stdout).not.toContain('not shown');
    expect(stdout.endsWith(NOTHING_WRITTEN)).toBe(true);
  });
});
