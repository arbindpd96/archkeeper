import { describe, expect, it } from 'vitest';
import { registeredEvents } from '../src/core/hook-events.js';
import { loadModule } from '../src/core/loader.js';
import { firstLock, readLock, serializeLock } from '../src/core/lock.js';
import { planInstall } from '../src/core/plan.js';
import { render, type RenderTree } from '../src/core/render.js';
import { planUninstall } from '../src/core/uninstall-plan.js';
import { memoryReader, plainManifest } from './kit-fixtures.js';
import { applied, CONTEXT, OWNS_ALL, snapshotOf, TEST_BRAND, TEST_KIT, textAt } from './plan-fixtures.js';
import { settingsProblems } from './static-rules.js';

const SETTINGS = '.claude/settings.json';
const SCRIPT = `${TEST_BRAND.hookDir}/note.mjs`;
const KEYS = [`hooks.PostToolUse ${SCRIPT}`, `hooks.PostToolUseFailure ${SCRIPT}`];

/** A module with one hook that runs after a command, whether that passed or failed. */
function rendered(): RenderTree {
  const fields = { matcher: 'Bash', if: 'Bash(npm *)', script: 'dist/hooks/note.mjs', timeout: 10 };
  const manifest = plainManifest('note', {
    files: [{ to: SETTINGS, strategy: 'json', target: 'project' }],
    hooks: ['PostToolUse', 'PostToolUseFailure'].map((event) => ({ event, ...fields })),
  });
  const read = memoryReader({
    'modules/note/module.json': JSON.stringify(manifest),
    'dist/hooks/note.mjs': 'export {};\n',
  });
  return render([loadModule('note', read)], { stack: [] }, TEST_BRAND);
}

function installed(settings?: string) {
  const start = snapshotOf(settings === undefined ? {} : { [SETTINGS]: settings });
  const plan = planInstall(rendered(), start, undefined, CONTEXT);
  return { lock: plan.lock, snapshot: applied(start, plan) };
}

describe('a hook on PostToolUseFailure', () => {
  it('goes into the settings with its matcher and its if, as on any tool event', () => {
    const text = textAt(installed().snapshot, SETTINGS);
    const { hooks } = JSON.parse(text) as { hooks: Record<string, unknown[]> };
    expect(Object.keys(hooks)).toEqual(['PostToolUse', 'PostToolUseFailure']);
    expect(hooks.PostToolUseFailure).toEqual(hooks.PostToolUse);
    expect(hooks.PostToolUseFailure).toMatchObject([{ matcher: 'Bash', hooks: [{ if: 'Bash(npm *)' }] }]);
    expect(settingsProblems(text, TEST_BRAND)).toEqual([]);
    expect(registeredEvents(text, TEST_BRAND)).toMatchObject({ kit: Object.keys(hooks), own: [] });
  });

  it('has a key of its own in the lock, which reads back', () => {
    const { lock } = installed();
    expect([...(lock.json.get(SETTINGS)?.keys() ?? [])]).toEqual(expect.arrayContaining(KEYS));
    const back = firstLock(readLock(serializeLock(lock), TEST_KIT, TEST_BRAND));
    expect(back?.json.get(SETTINGS)).toEqual(lock.json.get(SETTINGS));
  });

  it('leaves with the kit, and the user’s own on the same event stays', () => {
    const own = { matcher: 'Bash', hooks: [{ type: 'command', command: './mine.sh' }] };
    const { lock, snapshot } = installed(JSON.stringify({ hooks: { PostToolUseFailure: [own] } }));
    expect(registeredEvents(textAt(snapshot, SETTINGS), TEST_BRAND).own).toEqual(['PostToolUseFailure']);
    const input = { lock, snapshot, state: [], folders: [] };
    const plan = planUninstall(input, { ownership: OWNS_ALL, brand: TEST_BRAND });
    const after = JSON.parse(textAt(applied(snapshot, plan), SETTINGS)) as object;
    expect(after).toMatchObject({ hooks: { PostToolUseFailure: [own] } });
    expect(JSON.stringify(after)).not.toContain(SCRIPT);
  });
});
