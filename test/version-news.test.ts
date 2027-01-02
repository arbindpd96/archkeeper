import { describe, expect, it } from 'vitest';
import type { UpdatePlanned, UpdateRun } from '../src/cli/update-run.js';
import { versionNews } from '../src/cli/version-news.js';
import { BRAND } from '../src/core/brand.js';
import { SETTINGS } from './update-helpers.js';

const CHECK = 'After a larger change without a passed test or check, Claude is asked for one.';
const ONE_MESSAGE = 'At the end of a turn it gets one message, not several.';
const LIST = 'Claude gets a list of your TypeScript, JavaScript and Python functions.';
const MEDIUM = ['safety', 'proof', 'feature-memory'];

interface Case {
  readonly from?: string | null;
  readonly to?: string;
  readonly modules?: readonly string[];
  readonly restore?: string;
  /** The parts whose own Stop hook their user took out of the settings, by its name. */
  readonly takenOut?: readonly string[];
  /** The settings once the update is written. */
  readonly settings?: string;
  readonly options?: ReadonlyMap<string, object>;
}

const GUARDED = `"${BRAND.hookDir}/guard-secrets.mjs"`;

function newsOf(given: Case): string[] {
  const { from = '0.4.0', to = '0.5.0', modules = MEDIUM, restore, takenOut = [] } = given;
  const { settings = GUARDED, options = new Map() } = given;
  const removed = takenOut.map((hook) => ({
    path: SETTINGS,
    key: `hooks.Stop ${BRAND.hookDir}/${hook}.mjs`,
  }));
  const run = { kit: { version: to }, flags: { restore }, brand: BRAND } as unknown as UpdateRun;
  const planned = { from, modules, settings, options, plan: { lock: { json: new Map(), removed } } };
  return versionNews(run, planned as unknown as UpdatePlanned);
}

describe('what an update says is new', () => {
  it.each<[string, Case, string[]]>([
    ['medium', {}, [CHECK, ONE_MESSAGE]],
    ['three lines at most', { modules: [...MEDIUM, 'duplicate-check'] }, [CHECK, ONE_MESSAGE, LIST]],
    ['one hook before, so nothing of several', { modules: ['safety', 'proof'] }, [CHECK]],
    ['a part that is off', { modules: ['safety', 'feature-memory'] }, []],
    ['a part whose hook its user took out', { takenOut: ['proof-stop'] }, []],
    [
      'a list that an option turns off',
      {
        modules: ['safety', 'duplicate-check'],
        options: new Map([['duplicate-check', { codeList: false }]]),
      },
      [],
    ],
    ['none of its parts', { modules: ['base'] }, []],
  ])('speaks only of parts that are on: %s', (_, given, expected) => {
    expect(newsOf(given)).toEqual(expected);
  });

  it.each<[string, Case, number]>([
    ['from an older version', { from: '0.1.0' }, 2],
    ['to a later version', { to: '0.6.1' }, 2],
    ['to a candidate of the version', { to: '0.5.0-rc.0' }, 2],
    ['from the version itself', { from: '0.5.0', to: '0.6.0' }, 0],
    ['within the version', { from: '0.5.0', to: '0.5.1' }, 0],
    ['to a version before it', { from: '0.3.2', to: '0.4.0' }, 0],
    ['without a lock', { from: null }, 0],
    ['from what is no version', { from: 'x' }, 0],
    ['with --restore, which moves no version', { restore: SETTINGS }, 0],
  ])('says it once, to those who come from before: %s', (_, given, lines) => {
    expect(newsOf(given)).toHaveLength(lines);
  });
});
