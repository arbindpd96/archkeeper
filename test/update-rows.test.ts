import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hookArgument } from '../src/core/render-json.js';
import { LOCAL_SETTINGS_FILE } from '../src/core/targets.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, configure, dropBases, edit, kitWith, NEXT, read, SETTINGS } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const SIDECAR = TEST_BRAND.sidecarSuffix;

// The kit after NEXT, whose why skill changes once more.
const LATER = {
  version: '1.2.0',
  catalog: kitWith({
    'modules/knowledge/files/skill-why.md': (text) =>
      `${text}\nCite the newest decision first.\nThen the oldest.\n`,
  }),
} as const;

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe("update's plan rows say what the apply does (#40, ADR-0014)", () => {
  it('says a blocks file with an edited block is updated but for the edit, when it drops another block', async () => {
    const dir = await initialised();
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    configure(dir, { modules: { remove: ['knowledge'] } });
    dropBases(dir);
    const result = await runUpdate(dir, ['--yes'], NEXT);
    expect(result.code).toBe(2);
    expect(read(dir, 'AGENTS.md')).toContain('Think hard before coding.');
    expect(read(dir, 'AGENTS.md')).not.toContain('acmekit:begin knowledge');
    expect(result.stdout).toContain(
      `  yours stays  AGENTS.md: updated but for your edits; the kit's version goes to AGENTS.md${SIDECAR}\n`,
    );
    expect(result.stdout).not.toContain('AGENTS.md: kept as it is');
  });

  it('lists the kit version a sidecar the user edited holds back, in place of the waiting sidecar', async () => {
    const dir = await initialised();
    edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
    dropBases(dir);
    expect((await runUpdate(dir, ['--yes'], NEXT)).code).toBe(2);
    edit(dir, `${WHY}${SIDECAR}`, (text) => `${text}\nMy review notes.\n`);
    const result = await runUpdate(dir, ['--dry-run', '--verbose'], LATER);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(
      `  kept      ${WHY}: the user changed it; ${WHY}${SIDECAR} was edited or is not the kit's, so it is left alone and the kit version is not offered; delete it once reviewed, and the next run offers the newest one\n`,
    );
    expect(result.stdout).not.toContain(`waits     ${WHY}${SIDECAR}`);
  });

  it('keeps a kit entry the user commented inside, though unchanged, rather than write the new version over it', async () => {
    const dir = await initialised();
    edit(dir, SETTINGS, (text) =>
      text.replace('"matcher": "Bash",', '// Team decision: Bash only.\n      "matcher": "Bash",'),
    );
    const longer = {
      version: '1.1.0',
      catalog: kitWith({
        'modules/safety/module.json': (text) =>
          text.replace('guard-bash.mjs", "timeout": 10', 'guard-bash.mjs", "timeout": 20'),
      }),
    };
    const result = await runUpdate(dir, ['--yes'], longer);
    expect(result.code).toBe(0);
    expect(read(dir, SETTINGS)).toContain('// Team decision: Bash only.');
    expect(result.stdout).toContain(
      `  kept      ${SETTINGS} hooks.PreToolUse ${TEST_BRAND.hookDir}/guard-bash.mjs: diverged: the kit has a new version, but the entry holds a comment, so it is kept as it is; delete the comment to take it\n`,
    );
  });
});

describe("update's stop-check line names the settings file whose registration keeps the hook (#40)", () => {
  const bundle = `${TEST_BRAND.hookDir}/stop-check.mjs`;
  const head = 'The stop check still runs "npm run test" before Claude stops: update keeps its hook while';
  const off = `to turn it off now, set checks.stop under options.stop-check in ${CONFIG} to []`;

  async function leftOut(prepare: (dir: string) => void): Promise<{ dir: string; stdout: string }> {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'])).code).toBe(0);
    prepare(dir);
    configure(dir, { modules: { remove: ['stop-check'] } });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, bundle))).toBe(true);
    expect(read(dir, SETTINGS)).not.toContain('stop-check.mjs');
    return { dir, stdout: result.stdout };
  }

  it('names .claude/settings.local.json while a registration there runs the bundle', async () => {
    const group = { hooks: [{ type: 'command', command: 'node', args: [hookArgument(bundle)] }] };
    const local = JSON.stringify({ hooks: { Stop: [group] } });
    const { stdout } = await leftOut((dir) => {
      writeFiles(dir, { [LOCAL_SETTINGS_FILE]: local });
    });
    expect(stdout).toContain(
      `${head} a registration in ${LOCAL_SETTINGS_FILE} still runs it; ${off}, or delete that registration.`,
    );
  });

  it('offers only checks.stop set to [] while .claude/settings.local.json is not a file the kit reads', async () => {
    const { stdout } = await leftOut((dir) => {
      mkdirSync(path.join(dir, LOCAL_SETTINGS_FILE));
    });
    expect(stdout).toContain(
      `${head} ${LOCAL_SETTINGS_FILE} is not a file the kit reads, since a registration there may still run it; ${off}.`,
    );
    expect(stdout).not.toContain('or delete that registration');
  });
});
