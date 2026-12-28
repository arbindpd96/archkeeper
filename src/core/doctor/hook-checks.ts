import { findNodeAtLocation } from 'jsonc-parser';
import { contentHash } from '../hash.js';
import { PROJECT_SETTINGS } from '../import-blocks.js';
import { SETTINGS_FILE } from '../manifest-schema.js';
import { scriptRegistrations } from '../ownable.js';
import { LOCAL_SETTINGS_FILE } from '../targets.js';
import { shown } from './fix-text.js';
import type { Found, Install } from './install.js';
import { UPDATE } from './kit-fix.js';
import { textOf, treeOf } from './project-settings.js';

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
  const isUnread = textOf(view, SETTINGS_FILE) === undefined && view.real(SETTINGS_FILE).kind !== 'missing';
  const known = [...tree.keys(), ...[...lock.files.keys()].filter((path) => ownable(path))];
  return [...new Set(known)]
    .filter((path) => path.startsWith(`${hookDir}/`) || lock.files.get(path)?.strategy === 'owned')
    .filter((path) => path.endsWith('.mjs'))
    .filter((path) => runs.some((isRun) => isRun(path)) || (isUnread && state(path) !== undefined));
}

function tested({ selfTest }: Install, path: string): Told | undefined {
  const status = selfTest(path);
  if (status === 0) return undefined;
  const fix = `run node ${shown(path)} --self-test to see which sample fails, and check your Node.js version.`;
  if (status === null) {
    const problem = 'this hook did not finish its self-test, so doctor cannot tell whether it works.';
    return { severity: 'info', problem, why: 'a hook that hangs holds up each call it checks.', fix };
  }
  const why = 'it is as the kit wrote it, so something on this machine stops it from doing its job.';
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
  if (isBase && lock.kit.version !== running) {
    return {
      severity: 'warn',
      problem: `this hook is not the one this kit (${running}) writes, so doctor did not run its self-test.`,
      why: `version ${shown(lock.kit.version)} may have written it, as the lock says, but only that version could tell.`,
      fix: `run ${UPDATE}, then doctor again.`,
    };
  }
  const why = 'Claude Code runs it on every matching call, and a changed guard may let anything through.';
  if (isBase) {
    const problem =
      'the lock says the kit wrote this hook, but this version of the kit writes another one; doctor did not run it.';
    return {
      severity: 'error',
      problem,
      why,
      fix: `see in git who changed it and the lock, then run ${UPDATE}.`,
    };
  }
  return {
    severity: 'error',
    problem: 'this hook is not as the kit wrote it, so doctor did not run it.',
    why,
    fix: `delete it and run ${UPDATE} --restore ${shown(path)}.`,
  };
}

function hookProblem(install: Install, path: string): Told | undefined {
  const kit = install.tree.get(path)?.[0]?.content;
  if (kit === undefined) return dropped(install, path);
  if (install.state(path) === undefined) {
    return {
      severity: 'error',
      problem: 'the settings run this hook, but the file is gone.',
      why: 'node fails before each call the hook should check, and Claude Code goes on without it.',
      fix: `run ${UPDATE} --restore ${shown(path)}.`,
    };
  }
  const text = textAt(install, path);
  const hash = text === undefined ? undefined : contentHash(text);
  return hash === contentHash(kit) ? tested(install, path) : changed(install, path, hash);
}

// The personal settings win over the shared ones, so what they turn off is off here, whatever safetyGaps finds there.
function personalFinding({ view }: Install): Told | undefined {
  const text = textOf(view, LOCAL_SETTINGS_FILE);
  if (view.real(LOCAL_SETTINGS_FILE).kind === 'missing') return undefined;
  if (text === undefined) {
    return {
      severity: 'info',
      problem: 'doctor could not read these personal settings, so it cannot tell which hooks they run.',
      why: 'a kit hook that only they run is not checked.',
      fix: 'make it a regular file that you can read.',
    };
  }
  const root = treeOf(text);
  if (root === undefined || findNodeAtLocation(root, ['disableAllHooks'])?.value !== true) return undefined;
  return {
    severity: 'warn',
    problem:
      'these personal settings set disableAllHooks, so no hook runs for you, the kit’s guards included.',
    why: 'the kit’s hooks are there and pass their self-tests, but nothing starts them on this machine.',
    fix: 'delete disableAllHooks there, unless you turned the hooks off on purpose.',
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
