import { findNodeAtLocation } from 'jsonc-parser';
import type { Brand } from '../brand.js';
import { npxLine } from '../command-words.js';
import { contentHash } from '../hash.js';
import { type ModuleManifest, SETTINGS_FILE } from '../manifest-schema.js';
import { baseName } from '../paths.js';
import { hookGroup, hookScriptPath, toJson } from '../render-json.js';
import { LOCAL_SETTINGS_FILE } from '../targets.js';
import { LIVE } from './check-traits.js';
import type { DoctorFinding, Told } from './finding.js';
import { shown } from './fix-text.js';
import type { Install } from './install.js';
import { textOf, treeOf } from './project-settings.js';

const EVENT = 'SessionStart';
/** The advice to look once more. */
export const AGAIN = `run ${npxLine('check', '--live')} again.`;
/** The advice where there is nothing to do. */
export const NOTHING = 'nothing is required.';

/** What the look at the running hooks takes from a project: the kit's own texts, and nothing of the project's. */
export interface LiveSetup {
  /** The files of the made-up project: each hook that runs at the start and is unchanged, and the settings. */
  readonly files: ReadonlyMap<string, string>;
  /** The hooks that are to be called. */
  readonly called: readonly string[];
  /** The hooks that run at the start, but are not as this kit writes them. */
  readonly changed: readonly string[];
  /** The hooks that Claude Code calls only while it works. */
  readonly later: readonly string[];
  /** The settings file of the project that turns all hooks off. */
  readonly offIn: string | undefined;
}

/** What one start of Claude Code left behind. */
export interface LiveStart {
  /** Its exit code, or null when it did not end in time. */
  readonly status: number | null;
  /** Its debug file, empty when it wrote none. */
  readonly log: string;
  /** Whether a hook of the kit made its state folder in the made-up project. */
  readonly marked: boolean;
}

const SWITCH = 'disableAllHooks';

// Each file keeps its own word in the made-up project.
// A `false` in the personal one undoes a `true` in the user's own settings; one in the shared file does not.
function switchIn({ view }: Install, file: string): { readonly [SWITCH]?: boolean } {
  const root = treeOf(textOf(view, file) ?? '');
  const value: unknown = root && findNodeAtLocation(root, [SWITCH])?.value;
  return typeof value === 'boolean' ? { [SWITCH]: value } : {};
}

/** Prepares the look for the kit hooks that a project's settings run; `own` is every hook the kit has. */
export function liveSetup(
  install: Install,
  hooks: readonly string[],
  own: ModuleManifest['hooks'],
  brand: Brand,
): LiveSetup {
  const atStart = own.filter(({ event }) => event === EVENT);
  const isAtStart = (path: string): boolean =>
    atStart.some(({ script }) => hookScriptPath(script, brand) === path);
  const files = new Map<string, string>();
  for (const path of hooks.filter(isAtStart)) {
    const kit = install.tree.get(path)?.[0]?.content;
    const found = install.state(path);
    const isSame =
      found?.kind === 'file' && kit !== undefined && contentHash(found.content) === contentHash(kit);
    if (isSame) files.set(path, kit);
  }
  const called = [...files.keys()];
  const groups = atStart
    .filter(({ script }) => files.has(hookScriptPath(script, brand)))
    .map((hook) => hookGroup(hook, brand, new Set()));
  const personal = switchIn(install, LOCAL_SETTINGS_FILE);
  const shared = switchIn(install, SETTINGS_FILE);
  files.set(LOCAL_SETTINGS_FILE, toJson(personal));
  files.set(SETTINGS_FILE, toJson({ ...shared, hooks: { [EVENT]: groups } }));
  const sharedOff = shared[SWITCH] === true ? SETTINGS_FILE : undefined;
  return {
    files,
    called,
    changed: hooks.filter((path) => isAtStart(path) && !called.includes(path)),
    later: hooks.filter((path) => !isAtStart(path)),
    offIn: personal[SWITCH] === true ? LOCAL_SETTINGS_FILE : sharedOff,
  };
}

interface Answer {
  readonly failed: boolean;
  readonly time: string;
  readonly words: string;
}

// Such as `Hooks: SessionStart:startup [node …/session-start.mjs] finished with status 0 (99ms)`.
// What a failed hook said follows within a few lines, as JSON.
function answerOf(lines: readonly string[], path: string): Answer | undefined {
  const at = lines.findIndex((line) => line.includes(`Hooks: ${EVENT}`) && line.includes(path));
  if (at < 0) return undefined;
  const line = lines[at] ?? '';
  const end = line.slice(line.indexOf(path)).split('] ')[1] ?? '';
  const [, status, ms] = /status (\d+)(?: \((\d+)ms\))?/.exec(end) ?? [];
  const said = /stderr:\\n(.+)"/.exec(lines.slice(at + 1, at + 4).join('\n'))?.[1];
  return {
    failed: status === undefined ? /^(?:timed out|cancelled|failed)/.test(end) : status !== '0',
    time: ms === undefined ? '' : ` (${ms} ms)`,
    words: shown(`${end}${said === undefined ? '' : `: ${said.replaceAll('\\n', ' ')}`}`),
  };
}

const NOT_CALLED =
  'look for disableAllHooks in your own ~/.claude/settings.json. If it is not there, ask whether your organisation allows only its own hooks.';

function troubled(words: string): Pick<Told, 'problem' | 'fix'> {
  if (words.startsWith('failed to start')) {
    return {
      problem: 'Claude Code called this hook, but could not start node, which runs it.',
      fix: `see that the program you start Claude Code from finds node, then ${AGAIN}`,
    };
  }
  const isLate = /^(?:timed out|cancelled)/.test(words);
  return {
    problem: `Claude Code called this hook, but it did not run well: ${words}.`,
    fix: isLate
      ? `${AGAIN} If the hook is too slow again, open an issue.`
      : `run ${npxLine('check')}: it tests this hook by itself. If it passes there, open an issue with the words above.`,
  };
}

function told({ failed, time, words }: Answer): Told {
  if (!failed) {
    const problem = `Claude Code called this hook as it started, and it ran${time}.`;
    return { severity: 'info', problem, why: 'so Claude Code runs hooks on this computer.', fix: NOTHING };
  }
  const why = 'Claude Code goes on without a hook that fails.';
  return { severity: 'error', why, ...troubled(words) };
}

const notCalled = (off: string | undefined): Told => ({
  severity: 'error',
  problem: 'Claude Code started, but did not call this hook.',
  why: 'it may call none of our other hooks either, the guards included.',
  fix: off === undefined ? NOT_CALLED : `delete disableAllHooks from ${off}, then ${AGAIN}`,
});

const finding = (file: string | null, words: Told): DoctorFinding => ({
  ...{ id: LIVE, line: null, local: true, ...words },
  file,
});

/** A note that the look could not say whether the hooks are called; `problem` is why, and `fix` what helps then. */
export function unseen(problem: string, fix: string): DoctorFinding {
  const why = 'so it stays open whether Claude Code calls the hooks.';
  return finding(null, { severity: 'info', problem, why, fix });
}

function unnamed(status: number | null): DoctorFinding {
  return status === null
    ? unseen(
        'Claude Code did not end in time and named no hook.',
        'run claude --init-only in an empty folder to see where it stops. A hook of your own may be slow or wait for an answer.',
      )
    : unseen(
        `Claude Code ended with exit code ${String(status)} and named no hook.`,
        `run claude update, then ${AGAIN}`,
      );
}

/** INS-23: a finding for each hook that was to be called, by what the start of Claude Code left behind. */
export function calledFindings({ called, offIn: off }: LiveSetup, start: LiveStart): DoctorFinding[] {
  const lines = start.log.split('\n');
  const answers = called.map((path) => [path, answerOf(lines, path)] as const);
  const isSilent = answers.every(([, answer]) => answer === undefined);
  if (isSilent && !start.marked && (start.status !== 0 || start.log === '')) {
    return [unnamed(start.status)];
  }
  // A Claude Code that words its debug file in another way still leaves the folder that the hook made.
  const byFolder = isSilent && start.marked ? { failed: false, time: '', words: '' } : undefined;
  return answers.map(([path, answer = byFolder]) =>
    finding(path, answer === undefined ? notCalled(off) : told(answer)),
  );
}

/** INS-23: the hooks that the look cannot try, so that nobody takes its answer for all of them. */
export function untriedFindings({ changed, later }: LiveSetup): DoctorFinding[] {
  const names = later.map((path) => shown(baseName(path).replace(/\.mjs$/, ''))).join(', ');
  return [
    ...changed.map((path) =>
      finding(path, {
        severity: 'info',
        problem: 'not tried, since this hook is not as we wrote it.',
        why: '--live starts only hooks that are ours.',
        fix: `see what ${npxLine('check')} says about it.`,
      }),
    ),
    ...(names === ''
      ? []
      : [
          finding(null, {
            severity: 'info',
            problem: `not tried: ${names}.`,
            why: 'Claude Code calls these only while it works.',
            fix: NOTHING,
          }),
        ]),
  ];
}
