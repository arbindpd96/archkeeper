import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import { sidecarPath } from '../core/sidecar.js';
import { badge, type Row, rows } from './look/blocks.js';
import { type Content, fold, page, toned } from './look/lines.js';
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
}

/** The last screen of an update: that everything fits, or each file to settle and how. */
export function updatedPage(theme: Theme, facts: UpdatedFacts, brand: Brand): string {
  const { backup, waiting, steps, staysOff } = facts;
  const files = waitingFiles(waiting);
  const isMine = files.length === 0;
  return page(
    [
      ...fold(theme, endOf(theme, facts, files.length)),
      ...(backup === undefined ? [] : fold(theme, ['The files as they were: ', toned('strong', backup)])),
    ],
    ...files.map(([file, what]) => [...fold(theme, toned('strong', file)), ...fold(theme, what)]),
    ...howToSettle(theme, waiting, brand),
    staysOff.filter((line) => line !== '').flatMap((line) => fold(theme, line)),
    stepRows(theme, steps, isMine),
  );
}

function endOf(theme: Theme, { changed, choice, staysOff }: UpdatedFacts, waiting: number): Content {
  if (waiting > 0) {
    const open = `${countOf(waiting)} to settle`;
    return badge(theme, 'look', changed ? `Updated, with ${open}.` : `Nothing new, but ${open}.`);
  }
  if (!changed) return badge(theme, 'done', 'Up to date. Nothing was written.');
  const [part] = choice?.ids ?? [];
  if (choice === undefined || part === undefined) return badge(theme, 'done', 'Updated. Everything fits.');
  if (staysOff.length > 0) return badge(theme, 'look', `${part} stays off for now.`);
  return badge(theme, 'done', choice.isOn ? `${part} is on.` : `${part} is off. What you wrote stays.`);
}

/** Each file that waits for the person, with what is in it. */
function waitingFiles({ sidecars, conflicts, gitConflicts }: Waiting): (readonly [string, string])[] {
  const what = (file: string): string => {
    if (gitConflicts.includes(file)) return 'Git left a conflict in it. Settle it first.';
    return isReject(file)
      ? 'You and the update changed the same line. Yours stands, and this file holds ours.'
      : 'You and the update changed the same line. Both are kept.';
  };
  return [
    ...conflicts.map((file) => [file, what(file)] as const),
    ...sidecars.map((file) => [file, 'Our new version, beside yours, which stays as it is.'] as const),
  ];
}

const KEEP = 'Keep what you want of each, and delete the <<<<<<<, |||||||, ======= and >>>>>>> lines.';

const TAKE_REJECT = 'Take what you want of each .rej file into the file beside it, then delete it.';
const TAKE = 'Take what you want of our new version into your file, and delete ours. Then run:';
const REPLACE =
  'We add to a JSON file only where it is a plain text file, no link and no folder. Put such a file in its place, ' +
  'delete our new version, then run the line below; or keep both as they are.';

/** How to settle what waits, one way a block. */
function howToSettle(theme: Theme, waiting: Waiting, brand: Brand): string[][] {
  const { sidecars, conflicts, gitConflicts, resolveCommand } = waiting;
  const ours = conflicts.filter((file) => !gitConflicts.includes(file));
  const json = new Set([SETTINGS_FILE, MCP_FILE].map((file) => sidecarPath(file, brand)));
  const way = (isNeeded: boolean, words: string, command?: string): string[][] =>
    isNeeded
      ? [[...fold(theme, words), ...(command === undefined ? [] : fold(theme, toned('command', command)))]]
      : [];
  const byHand = resolveCommand === undefined;
  return [
    ...way(
      !byHand && ours.length > 0,
      'Type in Claude Code. It shows both sides, you decide.',
      resolveCommand,
    ),
    ...way(byHand && ours.some((file) => !isReject(file)), KEEP),
    ...way(byHand && ours.some(isReject), TAKE_REJECT),
    ...way(gitConflicts.length > 0, `For the conflict that git left: ${KEEP} Then run:`, npxLine('update')),
    ...way(
      sidecars.some((file) => !json.has(file)),
      TAKE,
      npxLine('update'),
    ),
    ...way(
      sidecars.some((file) => json.has(file)),
      REPLACE,
      npxLine('update'),
    ),
  ];
}

function stepRows(theme: Theme, steps: readonly string[], isMine: boolean): string[] {
  const restart = isMine
    ? 'Commit, then start Claude Code again.'
    : 'Settle that and commit, then start Claude Code again.';
  const said = steps.map((step) => (step === RESTART_STEP ? restart : step));
  const [only] = said;
  if (said.length === 1 && only !== undefined) return fold(theme, only);
  return rows(
    theme,
    said.map((text, i): Row => ({ label: String(i + 1), text })),
  );
}
