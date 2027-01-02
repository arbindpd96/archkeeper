import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { UNINSTALL_REASONS } from '../core/uninstall-outcome.js';
import type { UninstallPlan } from '../core/uninstall-plan.js';
import { backupsFolder } from './backup.js';
import { commandLines } from './command-lines.js';
import { mark } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { fold, page, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { countOf, someOf } from './plan-rows.js';
import { shortFolder } from './screen.js';
import { startAgain } from './updated-screen.js';

const CHANGED: ReadonlySet<string> = new Set([
  UNINSTALL_REASONS.changed,
  UNINSTALL_REASONS.changedDoc,
  UNINSTALL_REASONS.own,
]);

/** What the plan of a removal shows. */
export interface RemoveFacts {
  /** The project's folder. */
  readonly root: string;
  readonly plan: UninstallPlan;
  /** The deny and ask rules that go, and what goes only with `--force`, each by name (ADR-0014). */
  readonly named: readonly Row[];
  /** How many changed files, blocks and entries `--force` would take too. */
  readonly forcible: number;
  /** What follows the plan: a question, nothing after a dry run, or the removal itself with `--yes`. */
  readonly next: 'asks' | 'ends' | 'removes';
  /** Sentences about what stays beside the plan, such as the notes of the person's own agents. */
  readonly stays: readonly string[];
  /** Every row of the plan, for `--verbose`. */
  readonly every?: readonly Row[];
}

/** What a removal takes, what it keeps and where the backup goes. */
export function removePage(theme: Theme, facts: RemoveFacts, brand: Brand): string {
  const { root, every, forcible, stays, next } = facts;
  return page(
    mark(theme, 'remove', shortFolder(theme, path.basename(root)), brand),
    rows(theme, every ?? planRows(theme, facts, brand)),
    stays.flatMap((sentence) => commandLines(theme, sentence)),
    forcible === 0 ? [] : forceLines(theme, next),
  );
}

// Once the removal has run, a second one could not take the rest, so then there is no command to run.
function forceLines(theme: Theme, next: RemoveFacts['next']): string[] {
  if (next === 'removes') return fold(theme, 'Only --force removes what you changed too.');
  return [
    ...fold(theme, `To remove what you changed too, ${next === 'asks' ? 'answer No and ' : ''}run:`),
    ...fold(theme, toned('command', npxLine('remove', '--force'))),
  ];
}

function planRows(theme: Theme, { plan, named }: RemoveFacts, brand: Brand): Row[] {
  const { displayName, stateDir } = brand;
  // Setup counts without our records too, so that the two numbers agree.
  const files = [...plan.writes].filter(([file]) => !file.startsWith(`${stateDir}/`));
  const edited = files.flatMap(([file, text]) => (text === null ? [] : [file]));
  const gone = files.length - edited.length;
  const [first, ...more] = [
    ...(gone === 0 ? [] : [`${countOf(gone)} of ${displayName}`]),
    ...(edited.length === 0 ? [] : [`its lines in ${someOf(theme, edited)}`]),
    `its records in ${stateDir}/`,
  ];
  return [
    { label: 'Gone', role: 'danger', text: first.replace(/^its/, `${displayName}'s`) },
    ...more.map((text) => ({ label: '', text })),
    ...named,
    { label: 'Kept', role: 'done', text: keptWords(theme, plan)?.join(' ') ?? 'everything you wrote' },
    { label: 'Backup', text: `${backupsFolder(brand)}/` },
  ];
}

// How many of the person's files stay, and their names; undefined when there are none among ours.
function keptWords(theme: Theme, { kept }: UninstallPlan): [count: string, names: string] | undefined {
  const files = [...new Set(kept.map((one) => one.path))];
  if (files.length === 0) return undefined;
  const what = kept.every(({ reason }) => CHANGED.has(reason)) ? 'you changed' : 'you changed or added';
  return [`${countOf(files.length)} ${what}:`, someOf(theme, files)];
}

/** What was removed and where the copies are. */
export interface RemovedFacts {
  readonly plan: UninstallPlan;
  readonly backup: string | undefined;
  /** The command that removes the plugin, while that is still installed. */
  readonly pluginCommand: string | undefined;
  /** Whether the folder is in no git repository. */
  readonly noGit?: boolean;
}

/** The last screen of a removal. */
export function removedPage(theme: Theme, { plan, backup, pluginCommand, noGit }: RemovedFacts): string {
  const kept = keptWords(theme, plan);
  const end =
    kept === undefined
      ? fold(theme, badge(theme, 'done', 'Removed. Your project is yours alone again.'))
      : [...fold(theme, badge(theme, 'look', `Removed, except ${kept[0]}`)), ...fold(theme, kept[1])];
  return page(
    [
      ...end,
      ...(backup === undefined ? [] : fold(theme, ['The files as they were: ', toned('strong', backup)])),
    ],
    pluginCommand === undefined
      ? []
      : [
          ...fold(theme, 'The plugin in Claude Code is still there. Remove it with:'),
          ...fold(theme, toned('command', pluginCommand)),
        ],
    fold(theme, startAgain(noGit)),
    [
      ...fold(theme, 'Thank you for building with us.'),
      ...fold(theme, 'The way back:'),
      ...fold(theme, toned('command', npxLine())),
    ],
  );
}

/** What a folder without the kit gets, where there is nothing to remove. */
export function nothingToRemovePage(theme: Theme, brand: Brand): string {
  return page(
    mark(theme, 'remove', '', brand),
    fold(theme, `${brand.displayName} is not set up here. There is nothing to remove.`),
  );
}
