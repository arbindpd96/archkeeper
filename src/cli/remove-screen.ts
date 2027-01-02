import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { UNINSTALL_REASONS } from '../core/uninstall-outcome.js';
import type { UninstallPlan } from '../core/uninstall-plan.js';
import { backupsFolder } from './backup.js';
import { mark } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { fold, page, shortened, type Toned, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { countOf, noticeRows } from './plan-rows.js';
import type { Notice } from './update-report.js';

const LONGEST_FOLDER = 24;
const LONGEST_NAME = 40;
const NAMED = 3;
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
  readonly named: readonly Notice[];
  /** How many changed files, blocks and entries `--force` would take too. */
  readonly forcible: number;
  /** Sentences about what stays beside the plan, such as the notes of the person's own agents. */
  readonly stays: readonly string[];
  /** Every row of the plan, for `--verbose`. */
  readonly every?: readonly Notice[];
}

/** What a removal takes, what it keeps and where the backup goes. */
export function removePage(theme: Theme, facts: RemoveFacts, brand: Brand): string {
  const { root, every, forcible, stays } = facts;
  return page(
    mark(theme, 'remove', shortened(theme, path.basename(root), LONGEST_FOLDER), brand),
    every === undefined ? rows(theme, planRows(theme, facts, brand)) : rows(theme, noticeRows(every)),
    stays.flatMap((sentence) => fold(theme, withCommand(sentence))),
    forcible === 0
      ? []
      : [
          ...fold(theme, 'To remove what you changed too, answer No and run:'),
          ...fold(theme, toned('command', npxLine('remove', '--force'))),
        ],
  );
}

// A command in a sentence stays in one piece, so that it can be copied.
function withCommand(sentence: string): (string | Toned)[] {
  return sentence.split(/"(claude [^"]+)"/).map((part, i) => (i % 2 === 1 ? toned('command', part) : part));
}

function planRows(theme: Theme, { plan, named }: RemoveFacts, brand: Brand): Row[] {
  const edited = [...plan.writes].flatMap(([file, text]) => (text === null ? [] : [file]));
  // The lock goes too, and no write of the plan says so.
  const gone = plan.writes.size - edited.length + 1;
  return [
    { label: 'Gone', role: 'danger', text: `${countOf(gone)} of ${brand.displayName}` },
    ...(edited.length === 0 ? [] : [{ label: '', text: `its lines in ${someOf(theme, edited)}` }]),
    ...noticeRows(named),
    { label: 'Kept', role: 'done', text: keptText(theme, plan) },
    { label: 'Backup', text: `${backupsFolder(brand)}/` },
  ];
}

function keptText(theme: Theme, { kept }: UninstallPlan): string {
  const files = [...new Set(kept.map((one) => one.path))];
  if (files.length === 0) return 'everything you wrote';
  const what = kept.every(({ reason }) => CHANGED.has(reason)) ? 'you changed' : 'you changed or added';
  return `${countOf(files.length)} ${what}: ${someOf(theme, files)}`;
}

function someOf(theme: Theme, files: readonly string[]): string {
  const more = files.length - NAMED;
  const names = files.slice(0, NAMED).map((file) => shortened(theme, file, LONGEST_NAME));
  return more > 0 ? `${names.join(', ')} and ${countOf(more)} more` : names.join(', ');
}

/** What was removed and where the copies are. */
export interface RemovedFacts {
  readonly plan: UninstallPlan;
  readonly backup: string | undefined;
  /** The command that removes the plugin, while that is still installed. */
  readonly pluginCommand: string | undefined;
}

/** The last screen of a removal. */
export function removedPage(theme: Theme, { plan, backup, pluginCommand }: RemovedFacts): string {
  const files = new Set(plan.kept.map((one) => one.path)).size;
  const end =
    files === 0
      ? badge(theme, 'done', 'Removed. Your project is yours alone again.')
      : badge(theme, 'look', `Removed, except ${countOf(files)} of yours.`);
  return page(
    [
      ...fold(theme, end),
      ...(backup === undefined ? [] : fold(theme, ['The files as they were: ', toned('strong', backup)])),
    ],
    pluginCommand === undefined
      ? []
      : [
          ...fold(theme, 'The plugin in Claude Code is still there. Remove it with:'),
          ...fold(theme, toned('command', pluginCommand)),
        ],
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
