import { findNodeAtLocation } from 'jsonc-parser';
import { contentHash } from '../hash.js';
import { PROJECT_SETTINGS } from '../import-blocks.js';
import { SETTINGS_FILE } from '../manifest-schema.js';
import { scriptRegistrations } from '../ownable.js';
import { LOCAL_SETTINGS_FILE } from '../targets.js';
import { shown } from './fix-text.js';
import type { Found, Install } from './install.js';
import { UPDATE } from './kit-fix.js';
import { isUnread, textOf, treeOf } from './project-settings.js';

const REFUSES =
  'this project uses the strict permission preset, so Claude Code may refuse every call this guard checks.';

type Told = Pick<Found, 'severity' | 'problem' | 'why' | 'fix'>;

function textAt({ state }: Install, path: string): string | undefined {
  const found = state(path);
  return found?.kind === 'file' ? found.content : undefined;
}

/**
 * The kit hook scripts that the project's shared or personal settings run, read as Claude Code reads them. Shared
 * settings that are there and cannot be read may run each one that is there, as update takes it too.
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

function tested({ selfTest }: Install, path: string): Told | undefined {
  const status = selfTest(path);
  if (status === 0) return undefined;
  const fix = `run node ${shown(path)} --self-test to see which sample fails, and check your Node.js version.`;
  if (status === null) {
    const problem = 'this hook did not finish its self-test.';
    return { severity: 'info', problem, why: 'a hook that hangs holds up each call it checks.', fix };
  }
  const why = 'it is as the kit wrote it, so something on this machine stops it.';
  return { severity: 'error', problem: 'this hook fails its self-test.', why, fix };
}

function dropped({ held }: Install, path: string): Told {
  const kept = held.get(path);
  return {
    severity: 'warn',
    problem: `the kit does not write this hook for the project any more, but ${kept ?? 'the settings still run it'}.`,
    why: 'no update changes it again, and doctor cannot tell what it does.',
    fix:
      kept === undefined
        ? `run ${UPDATE}, which removes the hook and its registration.`
        : `delete its registration from the settings and run ${UPDATE}.`,
  };
}

// The lock is committed, so a change that moves the lock's hash along with a script must be reported too (ADR-0014).
function changed({ lock, running }: Install, path: string, hash: string | undefined): Told {
  const isBase = hash !== undefined && lock.files.get(path)?.base === hash;
  const problem = `this hook is not as this kit (${running}) writes it, so doctor did not run it.`;
  if (isBase && lock.kit.version !== running) {
    const why = `version ${shown(lock.kit.version)} may have written it, as the lock says, or someone changed both.`;
    return { severity: 'warn', problem, why, fix: `run ${UPDATE}, then doctor again.` };
  }
  const why = 'Claude Code runs it on every matching call, and a changed guard may let anything through.';
  const fix = isBase
    ? `the lock says the kit wrote it: see in git who changed both, then run ${UPDATE}.`
    : `delete it and run ${UPDATE} --restore ${shown(path)}.`;
  return { severity: 'error', problem, why, fix };
}

function hookProblem(install: Install, path: string): Told | undefined {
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
  const text = textAt(install, path);
  const hash = text === undefined ? undefined : contentHash(text);
  return hash === contentHash(kit) ? tested(install, path) : changed(install, path, hash);
}

/** The personal settings win over the shared ones, so what they turn off is off here, whatever the shared ones say. */
function personalFinding({ view }: Install): Told | undefined {
  if (isUnread(view, LOCAL_SETTINGS_FILE)) {
    return {
      severity: 'info',
      problem: 'doctor could not read these personal settings.',
      why: 'a kit hook that only they run is not checked.',
      fix: 'make it a regular file that you can read.',
    };
  }
  const root = treeOf(textOf(view, LOCAL_SETTINGS_FILE) ?? '');
  if (root === undefined || findNodeAtLocation(root, ['disableAllHooks'])?.value !== true) return undefined;
  return {
    severity: 'warn',
    problem: 'these personal settings set disableAllHooks, so no kit hook runs on this machine.',
    why: 'the kit’s guards are off for you.',
    fix: 'delete disableAllHooks, unless it is there on purpose.',
  };
}

/**
 * INS-08: each kit hook that the settings run must be there, as the running kit writes it, and pass its self-test. One
 * that differs from the running kit's is reported and never started, whatever the lock says of it (ADR-0014). The
 * personal settings must be readable and must not turn all hooks off.
 */
export function hookFindings(install: Install, hooks: readonly string[]): Found[] {
  const all = [
    ...hooks.map((file) => [file, hookProblem(install, file)] as const),
    [LOCAL_SETTINGS_FILE, personalFinding(install)] as const,
  ];
  return all.flatMap(([file, told]) =>
    told === undefined ? [] : [{ id: 'INS-08', file, line: null, ...told }],
  );
}
