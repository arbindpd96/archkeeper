import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { exists } from './helpers.js';
import { type InitRan, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { project } from './modules-same.js';
import { configure, disarmGuardBash, edit, LOCK, NEXT, read, SETTINGS } from './update-helpers.js';

interface Settings {
  readonly hooks?: Record<string, { hooks: { timeout?: number }[] }[]>;
  readonly permissions?: { deny?: string[] };
}

const GUARD_BASH = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
const EVERY_PART = ['safety', 'proof', 'resolve', 'permissions', 'doctor-fix', 'feature-memory', 'knowledge'];
const LOSSES = [
  ['safety', ['safety'], {}],
  ['every part', EVERY_PART, {}],
  ['safety, with a newer kit', ['safety'], NEXT],
] as const;

/** Each protection that works: a deny rule, or a guard that is registered and has its script. */
function protection(dir: string): string[] {
  if (!exists(dir, SETTINGS)) return [];
  const { hooks = {}, permissions = {} } = JSON.parse(read(dir, SETTINGS)) as Settings;
  const registered = JSON.stringify(hooks);
  const guards = ['guard-bash', 'guard-secrets'].filter(
    (name) => registered.includes(`${name}.mjs`) && exists(dir, `${TEST_BRAND.hookDir}/${name}.mjs`),
  );
  return [...guards, ...(permissions.deny ?? [])];
}

function change(dir: string, by: (settings: Settings) => void): void {
  edit(dir, SETTINGS, (text) => {
    const settings = JSON.parse(text) as Settings;
    by(settings);
    return `${JSON.stringify(settings, null, 2)}\n`;
  });
}

const noDenyRules = (dir: string): void => {
  change(dir, ({ permissions }) => delete permissions?.deny);
};
const noRegistrations = (dir: string): void => {
  change(dir, ({ hooks }) => delete hooks?.PreToolUse);
};
const slowGuards = (dir: string): void => {
  change(dir, ({ hooks }) => {
    for (const hook of (hooks?.PreToolUse ?? []).flatMap((group) => group.hooks)) hook.timeout = 33;
  });
};
const editedScript = (dir: string): void => {
  edit(dir, GUARD_BASH, (text) => `${text}// mine\n`);
};

function noSettingsInLock(text: string): string {
  const lock = JSON.parse(text) as { json: Record<string, object> };
  return `${JSON.stringify({ ...lock, json: { ...lock.json, [SETTINGS]: {} } }, null, 2)}\n`;
}

const STATES: Readonly<Record<string, readonly ((dir: string) => void)[]>> = {
  'as set up': [],
  'guards edited': [slowGuards],
  'deny rules gone': [noDenyRules],
  'guards edited, deny rules gone': [slowGuards, noDenyRules],
  'registrations gone': [noRegistrations],
  'registrations and deny rules gone': [noRegistrations, noDenyRules],
  'a guard that matches nothing': [
    (dir) => {
      disarmGuardBash(dir, TEST_BRAND);
    },
  ],
  'no lock': [
    (dir) => {
      unlinkSync(path.join(dir, LOCK));
    },
  ],
  'CRLF settings': [
    (dir) => {
      edit(dir, SETTINGS, (text) => text.replaceAll('\n', '\r\n'));
    },
  ],
  'a script edited': [editedScript],
  'a script edited, deny rules gone': [editedScript, noDenyRules],
  'registrations missing in the lock': [
    (dir) => {
      edit(dir, LOCK, (text) => text.replaceAll('hooks.PreToolUse', 'hooks.Stop'));
    },
  ],
  'settings missing in the lock': [
    (dir) => {
      edit(dir, LOCK, noSettingsInLock);
    },
  ],
};

// A run that loses nothing has one question less, whose answer the first try would give to the next one.
async function updateSayingYes(dir: string, kit: object): Promise<InitRan> {
  const person = { ...kit, interactive: true };
  const yes = ['yes', 'yes', 'yes'];
  const ran = await runUpdate(dir, [], { ...person, answers: [true, ...yes] }).catch(() => undefined);
  return ran ?? runUpdate(dir, [], { ...person, answers: yes });
}

it.each(Object.entries(STATES))(
  'update asks before protection goes, in a project with %s',
  { timeout: 60_000 },
  async (state, changes) => {
    for (const [what, remove, kit] of LOSSES) {
      const dir = await project('medium');
      for (const by of changes) by(dir);
      configure(dir, { modules: { remove } });
      const before = protection(dir);
      const ran = await updateSayingYes(dir, kit);
      const after = protection(dir);
      const lost = before.filter((one) => !after.includes(one));
      const asked =
        ran.asked.includes('Continue without safety?') || ran.asked[0]?.includes('without safety');
      if (lost.length > 0) expect(asked, `${what}: ${lost.join(', ')}`).toBe(true);
      if (state === 'as set up') expect(lost).toEqual(before);
    }
  },
);
