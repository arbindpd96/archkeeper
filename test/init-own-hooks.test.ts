import { symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canSymlink, fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { read, SETTINGS } from './update-helpers.js';

const LOCAL = '.claude/settings.local.json';
const WARNING = 'already has hooks of its own';
const SECRET = 'my-private-script';
const KIT_ARG = `\${CLAUDE_PROJECT_DIR}/${TEST_BRAND.hookDir}/memory-stop.mjs`;

const own = { type: 'command', command: `node ${SECRET}.mjs --token ${SECRET}` };
const kit = { type: 'command', command: 'node', args: [KIT_ARG] };

function settings(hooks: Readonly<Record<string, readonly object[]>>): string {
  const groups = Object.entries(hooks).map(([event, handlers]): [string, object[]] => [
    event,
    [{ hooks: handlers }],
  ]);
  return `${JSON.stringify({ hooks: Object.fromEntries(groups) }, null, 2)}\n`;
}

function project(files: Readonly<Record<string, string>> = {}): string {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, files);
  return dir;
}

describe("init beside a project's own hooks (#45)", () => {
  it('warns once, naming the events both use and the file, and keeps the hooks', async () => {
    const dir = project({ [SETTINGS]: settings({ PreToolUse: [own], Stop: [own], Notification: [own] }) });
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(`${WARNING} in ${SETTINGS} (PreToolUse, Stop); setup keeps them`);
    expect(result.stderr.split(WARNING)).toHaveLength(2);
    expect(result.stderr).not.toContain('Notification');
    expect(read(dir, SETTINGS)).toContain(own.command);
  });

  it.each([
    ['who is asked', [], { answers: ['medium', 'no'] }],
    ['who says --yes', ['--yes'], {}],
    ['who only looks', ['--dry-run'], {}],
  ])('tells a person in a row of the plan, and not in a warning before it: %s', async (_, args, more) => {
    const dir = project({ [SETTINGS]: settings({ PreToolUse: [own], Stop: [own] }) });
    const { stdout, stderr } = await runInit(dir, args, { interactive: true, ...more });
    expect(unfolded(stdout)).toContain(
      `Hooks yours in ${SETTINGS} (PreToolUse, Stop) stay, and ours run beside them. Remove any of yours that do the same. Undo`,
    );
    expect(stderr).toBe('');
  });

  it('quotes no command text from the settings, in the terminal, --json or a dry run', async () => {
    for (const args of [['--yes'], ['--json', '--yes'], ['--dry-run', '--json']]) {
      const dir = project({ [SETTINGS]: settings({ Stop: [own] }), [LOCAL]: settings({ Stop: [own] }) });
      const result = await runInit(dir, args);
      expect(result.stderr).toContain(WARNING);
      expect(result.stdout + result.stderr).not.toContain(SECRET);
    }
  });

  it('names the local settings too, with the events of each file', async () => {
    const dir = project({
      [SETTINGS]: settings({ Stop: [own] }),
      [LOCAL]: settings({ SessionStart: [own], Stop: [own] }),
    });
    const { stderr } = await runInit(dir, ['--yes']);
    expect(stderr).toContain(`in ${SETTINGS} (Stop) and ${LOCAL} (SessionStart, Stop); setup`);
  });

  it('says nothing on a second run, which changes nothing', async () => {
    const dir = project({ [SETTINGS]: settings({ Stop: [own] }) });
    expect((await runInit(dir, ['--yes'])).stderr).toContain(WARNING);
    const before = projectText(dir);
    expect((await runInit(dir, ['--yes'])).stderr).not.toContain(WARNING);
    expect(projectText(dir)).toBe(before);
  });

  it("does not take the kit's own entries for the user's, in exec or shell form", async () => {
    const shell = { type: 'command', command: `node "$CLAUDE_PROJECT_DIR/${TEST_BRAND.hookDir}/x.mjs"` };
    const dir = project({ [SETTINGS]: settings({ PreToolUse: [shell], Stop: [kit] }) });
    expect((await runInit(dir, ['--yes'])).stderr).not.toContain(WARNING);
  });

  it("finds the user's handler in one group with a kit handler", async () => {
    const dir = project({ [LOCAL]: settings({ Stop: [kit, own] }) });
    expect((await runInit(dir, ['--yes'])).stderr).toContain(`in ${LOCAL} (Stop); setup`);
  });

  it.each([
    ['no settings at all', {}],
    ['settings without hooks', { [SETTINGS]: '{ "model": "opus" }\n' }],
    [
      'an event with no handler',
      { [SETTINGS]: '{ "hooks": { "Stop": [], "PreToolUse": [{ "hooks": [] }] } }\n' },
    ],
    ['hooks only on events the kit leaves alone', { [SETTINGS]: settings({ Notification: [own] }) }],
    ['local settings that are not JSON', { [LOCAL]: 'not json\n' }],
  ])('says nothing for a project with %s', async (_name, files) => {
    const result = await runInit(project(files), ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain(WARNING);
  });

  it.runIf(canSymlink())(
    'reads linked settings, and says the sidecar holds the hooks that would run too',
    async () => {
      const dir = project({ [LOCAL]: settings({ SessionStart: [own] }) });
      const shared = path.join(tempDir(), 'settings.json');
      writeFileSync(shared, settings({ Stop: [own], Notification: [own] }));
      symlinkSync(shared, path.join(dir, SETTINGS));
      const first = await runInit(dir, ['--yes']);
      expect(first.code).toBe(2);
      expect(first.stderr).toContain(
        `${WARNING} in ${SETTINGS} (Stop) and ${LOCAL} (SessionStart); the kit's hooks in ${SETTINGS}${TEST_BRAND.sidecarSuffix} are on the same events, so Claude Code would run both once you add them;`,
      );
      expect(first.stdout + first.stderr).not.toContain(SECRET);
      expect((await runInit(dir, ['--yes'])).stderr).not.toContain(WARNING);
    },
  );

  it.runIf(canSymlink())('says nothing of linked settings that nest too deep to parse', async () => {
    const dir = project({ '.claude/x.md': '' });
    const shared = path.join(tempDir(), 'settings.json');
    writeFileSync(shared, `{ "hooks": ${'['.repeat(200_000)}`);
    symlinkSync(shared, path.join(dir, SETTINGS));
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(result.stderr).not.toContain(WARNING);
  });

  it.each([
    ['the shared settings turn every hook off', true, undefined, false],
    ['the local settings turn every hook off', undefined, true, false],
    ['the local settings turn them back on', true, false, true],
  ])('says so only where both would run: %s', async (_name, shared, local, warns) => {
    const withFlag = (disableAllHooks: boolean | undefined, hooks: string): string =>
      `${JSON.stringify({ ...(JSON.parse(hooks) as object), disableAllHooks })}\n`;
    const dir = project({
      [SETTINGS]: withFlag(shared, settings({ Stop: [own] })),
      [LOCAL]: withFlag(local, '{}'),
    });
    expect((await runInit(dir, ['--yes'])).stderr.includes(WARNING)).toBe(warns);
  });

  it('warns when a later run adds a kit event the project already uses', async () => {
    const dir = project({ [SETTINGS]: settings({ Stop: [own] }) });
    const without = '-safety,-feature-memory,-proof';
    expect((await runInit(dir, ['--yes', '--modules', without])).stderr).not.toContain(WARNING);
    const later = await runInit(dir, ['--yes', '--modules', '+safety,+feature-memory']);
    expect(later.stderr).toContain(`in ${SETTINGS} (Stop); setup`);
  });
});
