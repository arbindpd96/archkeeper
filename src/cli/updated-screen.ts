import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { MCP_FILE, SETTINGS_FILE } from '../core/manifest-schema.js';
import { sidecarPath } from '../core/sidecar.js';
import { counted } from '../core/text.js';
import { stepTexts } from './init-stop-check.js';
import { badge, type Row, rows, withCommand } from './look/blocks.js';
import { fold, page, type Toned, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { choiceSaved, partState, staysOff } from './module-news.js';
import { RESTART_STEP } from './plan-lines.js';
import { countOf } from './plan-rows.js';
import { backupLine, commandLines, type Said } from './screen.js';
import { isReject, type Waiting } from './update-conflicts.js';
import { turnsGuardsOff, type UpdatedFacts } from './update-run.js';

/** The last screen of an update: that everything fits, or each file to settle and how. */
export function updatedPage(theme: Theme, facts: UpdatedFacts, brand: Brand): string {
  const { backup, waiting } = facts;
  const files = waiting.sidecars.length + waiting.conflicts.length;
  const [first] = files === 0 && facts.changed ? facts.staysOff : [];
  const end =
    first === undefined ? endOf(theme, facts, files) : badge(theme, 'look', staysOff(first, ' for now'));
  const off: Said[] = facts.staysOff
    .filter((part) => part !== first)
    .map((part) => ({ text: staysOff(part) }));
  return page(
    [...fold(theme, end), ...backupLine(theme, backup)],
    ...howToSettle(theme, waiting, brand),
    (facts.staysOff.length === 0 ? [] : [...off, choiceSaved(facts.choice)]).flatMap((said) =>
      commandLines(theme, said),
    ),
    stepRows(theme, facts),
  );
}

// What the person asked for stands first. Guards that are off and a check that runs nothing never look like a success.
function endOf(theme: Theme, facts: UpdatedFacts, waiting: number): Toned {
  const part = partState(facts);
  if (waiting > 0) {
    const open = `${counted(waiting, 'file waits', 'files wait')} for your decision.`;
    return badge(theme, 'look', `${part ?? (facts.changed ? 'Updated' : 'Nothing new')}. ${open}`);
  }
  const isWarning = turnsGuardsOff(facts) || facts.stopRunsNothing === true;
  return badge(theme, isWarning ? 'look' : 'done', settledWords(facts, part));
}

function settledWords({ changed, choice }: UpdatedFacts, part: string | undefined): string {
  if (!changed) return `${part ?? 'Up to date'}. Nothing was written.`;
  if (part === undefined) return 'Updated. Everything fits.';
  return choice?.isOn === true ? `${part}.` : `${part}. What you wrote stays.`;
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
    resolve === undefined || ours.length === 0 ? [] : withCommand(theme, help, resolve),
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
  return withCommand(theme, `Then run this once${then}:`, npxLine('update'));
}

/** The last step after a change; without git there is nothing to commit to, and open work is looked at first. */
export function startAgain(noGit = false, openWork = false): string {
  if (noGit) return 'Start Claude Code again.';
  return `${openWork ? 'Look at the changes and commit them' : 'Commit'}, then start Claude Code again.`;
}

function stepRows(theme: Theme, { steps, waiting, noGit = false, openWork }: UpdatedFacts): string[] {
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
      ? startAgain(noGit, openWork)
      : `Settle the files above${noGit ? '' : ' and commit'}, then start Claude Code again.`;
  return numbered(
    theme,
    steps.map((step) => (step === RESTART_STEP ? restart : step)),
  );
}

function numbered(theme: Theme, steps: readonly string[]): string[] {
  const [only] = steps;
  if (steps.length === 1 && only !== undefined) return stepTexts(only).flatMap((text) => fold(theme, text));
  return rows(
    theme,
    steps.flatMap((step, i) =>
      stepTexts(step).map((text, part): Row => ({ label: part === 0 ? String(i + 1) : '', text })),
    ),
  );
}
