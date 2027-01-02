import { findNodeAtLocation } from 'jsonc-parser';
import { npxLine, WORDS } from '../command-words.js';
import { contentHash } from '../hash.js';
import { PROJECT_SETTINGS } from '../import-blocks.js';
import { SETTINGS_FILE } from '../manifest-schema.js';
import { scriptRegistrations } from '../held-scripts.js';
import { baseName } from '../paths.js';
import { LOCAL_SETTINGS_FILE } from '../targets.js';
import type { Told } from './finding.js';
import { shown } from './fix-text.js';
import type { Found, Install, SlowGit } from './install.js';
import { UPDATE } from './kit-fix.js';
import { isUnread, textOf, treeOf } from './project-settings.js';

const REFUSES =
  'this project uses the strict permission preset, so Claude Code 2.1.295 or later refuses every call this guard checks.';

function textAt({ state }: Install, path: string): string | undefined {
  const found = state(path);
  return found?.kind === 'file' ? found.content : undefined;
}

/**
 * The kit hook scripts that the project's shared or personal settings run.
 * Shared settings that cannot be read may run any of them, so then each script that is there counts, as in update.
 */
export function registeredHooks({ view, state, tree, lock, hookDir, ownable }: Install): string[] {
  const runs = PROJECT_SETTINGS.map((file) => scriptRegistrations(textOf(view, file)));
  const mayRun = isUnread(view, SETTINGS_FILE);
  const known = [...tree.keys(), ...[...lock.files.keys()].filter((path) => ownable(path))];
  return [...new Set(known)]
    .filter((path) => path.startsWith(`${hookDir}/`) || lock.files.get(path)?.strategy === 'owned')
    .filter((path) => path.endsWith('.mjs'))
    .filter((path) => runs.some((isRun) => isRun(path)) || (mayRun && state(path) !== undefined));
}

function tested({ selfTest }: Install, path: string): Told | SlowGit | undefined {
  const status = selfTest(path);
  if (status === 0) return undefined;
  if (typeof status === 'object' && status !== null) return status;
  const fix = `run node ${shown(path)} --self-test to see which sample fails, and check your Node.js version.`;
  if (status === null) {
    const problem = 'this hook did not finish its self-test.';
    return { severity: 'info', problem, why: 'a hook that hangs holds up each call it checks.', fix };
  }
  const why = 'it is as we wrote it, so something on this machine stops it.';
  return { severity: 'error', problem: 'this hook fails its self-test.', why, fix };
}

function dropped({ held }: Install, path: string): Told {
  const kept = held.get(path);
  return {
    severity: 'warn',
    problem: `we do not write this hook for the project any more, but ${kept ?? 'the settings still run it'}.`,
    why: `no update changes it again, and ${WORDS.check} cannot tell what it does.`,
    fix:
      kept === undefined
        ? `run ${UPDATE}, which removes the hook and its registration.`
        : `delete its registration from the settings and run ${UPDATE}.`,
  };
}

function hashOf(install: Install, path: string): string | undefined {
  const text = textAt(install, path);
  return text === undefined ? undefined : contentHash(text);
}

function isAsLocked({ lock }: Install, path: string, hash: string | undefined): boolean {
  return hash !== undefined && lock.files.get(path)?.base === hash;
}

/** Whether a hook differs from the running kit's only in the version that wrote it, as far as the lock can tell. */
function isFromOtherVersion(install: Install, path: string): boolean {
  const { lock, running, tree } = install;
  const kit = tree.get(path)?.[0]?.content;
  const hash = hashOf(install, path);
  const differs = kit !== undefined && hash !== contentHash(kit);
  return differs && lock.kit.version !== running && isAsLocked(install, path, hash);
}

function otherVersion({ lock, running, hookDir }: Install, paths: readonly string[]): Found[] {
  const [only] = paths;
  if (only === undefined) return [];
  const from = `from version ${shown(lock.kit.version)}, and this is ${running}`;
  const told = {
    severity: 'warn',
    why: `this is normal until you run update. The version comes from the lock, which a commit can change, so ${WORDS.check} runs no such hook.`,
    fix: `run ${UPDATE}, then ${npxLine('check')} again.`,
  } as const;
  const place = { id: 'INS-08', line: null };
  if (paths.length === 1) {
    return [
      { ...place, ...told, file: only, problem: `this hook is ${from}, so ${WORDS.check} did not run it.` },
    ];
  }
  const names = paths.map((path) => shown(baseName(path))).join(', ');
  const problem = `${String(paths.length)} hooks are ${from}, so ${WORDS.check} did not run them.`;
  return [{ ...place, ...told, file: hookDir, problem, why: `${told.why} They are ${names}.` }];
}

// The lock is committed, so a change that moves the lock's hash along with a script must be reported too (ADR-0014).
function changed(install: Install, path: string, hash: string | undefined): Told {
  const isBase = isAsLocked(install, path, hash);
  const problem = `this hook is not as this version (${install.running}) writes it, so ${WORDS.check} did not run it.`;
  const why = 'Claude Code runs it on every matching call, and a changed guard may let anything through.';
  const fix = isBase
    ? `the lock says that we wrote it: see in git who changed both, then run ${UPDATE}.`
    : `delete it and run ${UPDATE} --restore ${shown(path)}.`;
  return { severity: 'error', problem, why, fix };
}

// One finding for all the hooks that git held up, since none of them is at fault.
function heldUp({ hookDir }: Install, slow: readonly (SlowGit & { readonly file: string })[]): Found[] {
  const [first] = slow;
  if (first === undefined) return [];
  const names = slow.map(({ file }) => shown(baseName(file))).join(', ');
  const took = (first.gitMs / 1000).toFixed(1);
  const found: Found = {
    id: 'INS-08',
    severity: 'info',
    file: slow.length === 1 ? first.file : hookDir,
    line: null,
    problem: `git takes ${took} seconds or more to start here, so ${WORDS.check} could not test the hooks that need it: ${names}.`,
    why: 'nothing is broken, and our guards do not need git. But a session starts and a turn ends later here, or without what these hooks check.',
    fix: 'run git --version yourself. If that is slow too, look for what holds programs up, such as a virus scanner. If you cannot change it, you can leave it.',
  };
  return [found];
}

function hookProblem(install: Install, path: string): Told | SlowGit | undefined {
  const kit = install.tree.get(path)?.[0]?.content;
  if (kit === undefined) return dropped(install, path);
  if (install.state(path) === undefined) {
    return {
      severity: 'error',
      problem: 'the settings run this hook, but the file is gone.',
      why: install.refusing.has(path) ? REFUSES : 'Claude Code goes on without a hook that fails.',
      fix: `run ${UPDATE} --restore ${shown(path)}.`,
    };
  }
  const hash = hashOf(install, path);
  return hash === contentHash(kit) ? tested(install, path) : changed(install, path, hash);
}

/** The personal settings win over the shared ones, so what they turn off is off here, whatever the shared ones say. */
function personalFinding({ view }: Install): Told | undefined {
  if (isUnread(view, LOCAL_SETTINGS_FILE)) {
    return {
      severity: 'info',
      problem: `${WORDS.check} could not read these personal settings.`,
      why: 'a hook of ours that only they run is not checked.',
      fix: 'make it a regular file that you can read.',
    };
  }
  const root = treeOf(textOf(view, LOCAL_SETTINGS_FILE) ?? '');
  if (root === undefined || findNodeAtLocation(root, ['disableAllHooks'])?.value !== true) return undefined;
  return {
    severity: 'warn',
    problem: 'these personal settings set disableAllHooks, so no hook of ours runs on this machine.',
    why: 'our guards are off for you.',
    fix: 'delete disableAllHooks, unless it is there on purpose.',
  };
}

/**
 * INS-08: each kit hook that the settings run is there, unchanged and passes its self-test, or git was too slow for it.
 * A changed one is never started, whatever the lock says (ADR-0014); all those of another version share one finding.
 * It also reports personal settings that cannot be read or that turn all hooks off.
 */
export function hookFindings(install: Install, hooks: readonly string[]): Found[] {
  const older = hooks.filter((file) => isFromOtherVersion(install, file));
  const all = [
    ...hooks
      .filter((file) => !older.includes(file))
      .map((file) => [file, hookProblem(install, file)] as const),
    [LOCAL_SETTINGS_FILE, personalFinding(install)] as const,
  ];
  const slow = all.flatMap(([file, told]) =>
    told !== undefined && 'gitMs' in told ? [{ file, gitMs: told.gitMs }] : [],
  );
  return [
    ...otherVersion(install, older),
    ...all.flatMap(([file, told]) =>
      told === undefined || 'gitMs' in told ? [] : [{ id: 'INS-08', file, line: null, ...told }],
    ),
    ...heldUp(install, slow),
  ];
}
