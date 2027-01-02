import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import { sidecarPath } from '../core/sidecar.js';
import { commandLines } from './command-lines.js';
import { badge, type Row, rows } from './look/blocks.js';
import { fold, page, type Toned, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { RESTART_STEP } from './plan-lines.js';
import { countOf } from './plan-rows.js';
import { isReject, type Waiting } from './update-conflicts.js';
import type { ModuleChoice } from './update-run.js';

/** How an update ended. */
export interface UpdatedFacts {
  readonly changed: boolean;
  readonly backup?: string | undefined;
  readonly waiting: Waiting;
  /** The steps for the person, without those about files that wait. */
  readonly steps: readonly string[];
  /** Lines about a part that stays off although it was turned on. */
  readonly staysOff: readonly string[];
  readonly choice?: ModuleChoice | undefined;
  /** Whether the folder is in no git repository, so that nothing can be committed. */
  readonly noGit?: boolean;
}

/** The last screen of an update: that everything fits, or each file to settle and how. */
export function updatedPage(theme: Theme, facts: UpdatedFacts, brand: Brand): string {
  const { backup, waiting, steps } = facts;
  const files = waiting.sidecars.length + waiting.conflicts.length;
  const off = facts.staysOff.filter((line) => line !== '');
  const [why] = files === 0 && facts.changed ? off : [];
  const end =
    why === undefined
      ? endOf(theme, facts, files)
      : badge(theme, 'look', why.replace(' stays off', ' stays off for now'));
  return page(
    [
      ...fold(theme, end),
      ...(backup === undefined ? [] : fold(theme, ['The files as they were: ', toned('strong', backup)])),
    ],
    ...howToSettle(theme, waiting, brand),
    off.slice(why === undefined ? 0 : 1).flatMap((line) => commandLines(theme, line)),
    stepRows(theme, steps, waiting, facts.noGit),
  );
}

function endOf(theme: Theme, { changed, choice }: UpdatedFacts, waiting: number): Toned {
  if (waiting > 0) {
    const open = `${countOf(waiting)} ${waiting === 1 ? 'waits' : 'wait'} for your decision.`;
    return badge(theme, 'look', `${changed ? 'Updated' : 'Nothing new'}. ${open}`);
  }
  if (!changed) return badge(theme, 'done', 'Up to date. Nothing was written.');
  const [part] = choice?.ids ?? [];
  if (choice === undefined || part === undefined) return badge(theme, 'done', 'Updated. Everything fits.');
  return badge(theme, 'done', choice.isOn ? `${part} is on.` : `${part} is off. What you wrote stays.`);
}

const SAME = 'You and the update changed the same line.';
const KEEP =
  ' Keep what you want of each side, and delete the lines that mark them: ' +
  'they begin with <<<<<<<, |||||||, ======= and >>>>>>>.';
const TAKE_REJECT = ' Take what you want of it into the file beside it, then delete the .rej file.';
const TAKE = 'Our new version, beside yours. Take what you want of it into your file, then delete ours.';

const notAdded = (target: string): string =>
  `Our new version. We could not add to ${target}: it is a link, a folder or not plain text. ` +
  'Make it a plain file and delete ours, or keep both.';

/** Each file that waits for the person, with how to settle it right below; what git left comes first. */
function howToSettle(theme: Theme, waiting: Waiting, brand: Brand): string[][] {
  const { sidecars, conflicts, gitConflicts, resolveCommand: resolve } = waiting;
  const ours = conflicts.filter((file) => !gitConflicts.includes(file));
  const json = new Map([SETTINGS_FILE, MCP_FILE].map((file) => [sidecarPath(file, brand), file]));
  const names = (files: readonly string[]): string[] =>
    files.flatMap((file) => fold(theme, toned('strong', file)));
  const block = (files: readonly string[], words: string): string[][] =>
    files.length === 0 ? [] : [[...names(files), ...fold(theme, words)]];
  const byHand = (words: string): string => (resolve === undefined ? words : '');
  const these = ours.length === 1 ? 'this file' : `these ${countOf(ours.length)}`;
  const help = `For ${these}, type in Claude Code. It shows both sides, you decide.`;
  const marked = ours.filter((file) => !isReject(file));
  const besides = sidecars.filter((file) => !json.has(file));
  return [
    ...block(gitConflicts, `Git left a conflict here.${KEEP}`),
    ...block(marked, `${SAME} Both are kept.${byHand(KEEP)}`),
    ...block(
      ours.filter(isReject),
      `${SAME} Yours stands, and the .rej file holds ours.${byHand(TAKE_REJECT)}`,
    ),
    resolve === undefined || ours.length === 0
      ? []
      : [...fold(theme, help), ...fold(theme, toned('command', resolve))],
    ...block(besides, TAKE),
    ...sidecars.flatMap((file) => {
      const target = json.get(file);
      return target === undefined ? [] : block([file], notAdded(target));
    }),
  ];
}

/**
 * The kit's versions that stand beside the person's files, how to settle each, and what to run then. Setup's own steps
 * come below and say when to commit.
 */
export function besideYours(theme: Theme, sidecars: readonly string[], brand: Brand): string[][] {
  if (sidecars.length === 0) return [];
  const waiting = { sidecars, conflicts: [], gitConflicts: [], resolveCommand: undefined };
  return [...howToSettle(theme, waiting, brand), runUpdate(theme, '')];
}

function runUpdate(theme: Theme, then: string): string[] {
  return [...fold(theme, `Then run this once${then}:`), ...fold(theme, toned('command', npxLine('update')))];
}

/** The last step after a change; without git there is nothing to commit to. */
export function startAgain(noGit = false): string {
  return noGit ? 'Start Claude Code again.' : 'Commit, then start Claude Code again.';
}

function stepRows(theme: Theme, steps: readonly string[], waiting: Waiting, noGit = false): string[] {
  const { sidecars, conflicts, gitConflicts } = waiting;
  if (sidecars.length + gitConflicts.length > 0) {
    const others = steps.filter((step) => step !== RESTART_STEP);
    const again = others.length < steps.length;
    const commit = again ? ', commit,' : ' and commit';
    const then = `${noGit ? '' : commit}${again ? ' and start Claude Code again' : ''}`;
    return [...numbered(theme, others), ...runUpdate(theme, then)];
  }
  const restart =
    conflicts.length === 0
      ? startAgain(noGit)
      : `Settle the files above${noGit ? '' : ' and commit'}, then start Claude Code again.`;
  return numbered(
    theme,
    steps.map((step) => (step === RESTART_STEP ? restart : step)),
  );
}

function numbered(theme: Theme, steps: readonly string[]): string[] {
  const [only] = steps;
  if (steps.length === 1 && only !== undefined) return fold(theme, only);
  return rows(
    theme,
    steps.map((text, i): Row => ({ label: String(i + 1), text })),
  );
}
