import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { GITIGNORE_FILE } from '../core/manifest-schema.js';
import { type Kept, UNINSTALL_REASONS } from '../core/uninstall-outcome.js';
import type { UninstallPlan } from '../core/uninstall-plan.js';
import { backupsFolder } from './backup.js';
import { mark } from './look/banner.js';
import { badge, type Row, rows, withCommand } from './look/blocks.js';
import { fold, page } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { countOf, someOf } from './plan-rows.js';
import { backupLine, commandLines, notSetUpHere, type Said, shortFolder } from './screen.js';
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
  readonly stays: readonly Said[];
  /** Whether git shares the folder, so that a commit takes the setup from everybody. */
  readonly isShared?: boolean;
  /** Every row of the plan, for `--verbose`. */
  readonly every?: readonly Row[];
}

/** What a removal takes, what it keeps and where the backup goes. */
export function removePage(theme: Theme, facts: RemoveFacts, brand: Brand): string {
  const { root, every, forcible, stays, next } = facts;
  return page(
    mark(theme, 'remove', shortFolder(theme, path.basename(root)), brand),
    rows(theme, every ?? planRows(theme, facts, brand)),
    stays.flatMap((said) => commandLines(theme, said)),
    forcible === 0 ? [] : forceLines(theme, next),
  );
}

// Once the removal has run, a second one could not take the rest, so then there is no command to run.
function forceLines(theme: Theme, next: RemoveFacts['next']): string[] {
  if (next === 'removes') return fold(theme, 'Only --force removes what you changed too.');
  const first = next === 'asks' ? 'answer No and ' : '';
  return withCommand(theme, `To remove what you changed too, ${first}run:`, npxLine('remove', '--force'));
}

function planRows(theme: Theme, { plan, named, isShared = false }: RemoveFacts, brand: Brand): Row[] {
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
  const ours = ignoringWords(plan);
  const kept = keptWords(theme, plan);
  return [
    { label: 'Gone', role: 'danger', text: first.replace(/^its/, `${displayName}'s`) },
    ...more.map((text) => ({ label: '', text })),
    ...named,
    kept === undefined
      ? { label: 'Kept', role: 'done', text: 'everything you wrote' }
      : { label: 'Kept', role: 'look', text: kept.join(' ') },
    ...(ours === undefined ? [] : [{ label: 'Ours', text: `our lines in .gitignore stay. ${ours}` }]),
    { label: 'Backup', text: `${backupsFolder(brand)}/` },
    ...(isShared ? [{ label: 'Team', text: 'gone for everybody once you commit' }] : []),
  ];
}

// Our block in `.gitignore` that stays since it keeps a file out of git, by the reason `stillIgnoring` gives.
const isIgnoring = ({ path: file, reason }: Kept): boolean =>
  file === GITIGNORE_FILE && reason.startsWith('it ignores ');

// That reason as sentences about our lines; undefined when they go.
function ignoringWords({ kept }: UninstallPlan): string | undefined {
  const words = kept.find(isIgnoring)?.reason.replace('it ignores', 'They ignore');
  return words && `${words.replace('without it; delete the block', 'without them. Delete them')}.`;
}

// How many of the person's files stay, and their names; undefined when there are none among ours.
function keptWords(theme: Theme, plan: UninstallPlan): [count: string, names: string] | undefined {
  const kept = plan.kept.filter((one) => !isIgnoring(one));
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

function removedLines(theme: Theme, plan: UninstallPlan, ours: string | undefined): string[] {
  const kept = keptWords(theme, plan);
  if (kept !== undefined) {
    return [...fold(theme, badge(theme, 'look', `Removed, except ${kept[0]}`)), ...fold(theme, kept[1])];
  }
  return fold(
    theme,
    ours === undefined
      ? badge(theme, 'done', 'Removed. Your project is yours alone again.')
      : badge(theme, 'look', 'Removed, except our lines in .gitignore.'),
  );
}

/** The last screen of a removal. */
export function removedPage(theme: Theme, { plan, backup, pluginCommand, noGit }: RemovedFacts): string {
  const ours = ignoringWords(plan);
  return page(
    [...removedLines(theme, plan, ours), ...backupLine(theme, backup)],
    ours === undefined
      ? []
      : fold(theme, `${keptWords(theme, plan) ? 'Our lines in .gitignore stay too. ' : ''}${ours}`),
    pluginCommand === undefined
      ? []
      : withCommand(theme, 'The plugin in Claude Code is still there. Remove it with:', pluginCommand),
    fold(theme, startAgain(noGit)),
    [...fold(theme, 'Thank you for building with us.'), ...withCommand(theme, 'The way back:', npxLine())],
  );
}

/** What a folder without the kit gets, where there is nothing to remove. */
export function nothingToRemovePage(theme: Theme, root: string, brand: Brand): string {
  return page(
    mark(theme, 'remove', shortFolder(theme, path.basename(root)), brand),
    fold(theme, notSetUpHere(brand, 'There is nothing to remove.')),
  );
}
