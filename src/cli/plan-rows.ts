import { type HeldCause, heldCause } from '../core/held-cause.js';
import type { PlanOp } from '../core/plan-types.js';
import { counted } from '../core/text.js';
import { UNINSTALL_REASONS } from '../core/uninstall-outcome.js';
import type { Row } from './look/blocks.js';
import { shortened } from './look/lines.js';
import type { Role, Theme } from './look/theme.js';
import type { StyleFormat } from './output.js';
import { wholeCommands } from './screen.js';
import { DENY_OR_ASK_RULE, named, type Notice } from './update-report.js';

/** A number of files in words, with a word such as `new ` before "files" where one is given. */
export function countOf(files: number, kind = ''): string {
  return counted(files, `${kind}file`);
}

/** The row that promises a person that their own lines stay. */
export const YOURS: Row = { label: 'Yours', text: 'your own lines stay as they are' };

/** The row for the records that a run writes in a folder of the kit's own. */
export function recordRow(folder: string): Row {
  return { label: 'Ours', text: `our records in ${folder}/` };
}

const NAMED = 3;
const LONGEST_NAME = 40;

/** The first files by name, and how many more there are. */
export function someOf(theme: Theme, files: readonly string[]): string {
  const more = files.length - NAMED;
  const names = files.slice(0, NAMED).map((file) => shortened(theme, file, LONGEST_NAME));
  return more > 0 ? `${names.join(', ')} and ${countOf(more)} more` : names.join(', ');
}

function roleOf(style: StyleFormat): Role {
  if (style === 'red') return 'danger';
  return style === 'green' ? 'done' : 'look';
}

/** The labels a screen has for those of a script's rows. */
const LABELS: Readonly<Record<string, string>> = {
  renamed: 'Renamed',
  waits: 'Waits',
  removes: 'Gone',
  modify: 'Edited',
  kept: 'Kept',
  left: 'Kept',
  stays: 'Kept',
  'left out': 'Left out',
};

// Why something stays, in words for a person. Each cause has a line, so that a new one is not forgotten here.
// Where there are no words yet, a person reads the reason that a script gets.
const WHY_KEPT: Readonly<Record<HeldCause, string | undefined>> = {
  changed: 'you changed it, so it stays',
  ambiguous: 'several hooks run this file and none is as we wrote it, so each stays',
  commented:
    'you wrote a comment in it, so it stays. To get our new version, delete the comment and update again',
  scriptGone: undefined,
  scriptEdited: undefined,
  dropped: undefined,
  deleted: undefined,
  git: undefined,
  unownable: undefined,
  sidecarEdited: undefined,
  sidecarUnsure: undefined,
};

function wordsOf(text: string, op: PlanOp | undefined): string {
  const cause = op && heldCause(op);
  const why = cause && WHY_KEPT[cause];
  return op === undefined || why === undefined ? text : `${named(op)}: ${why}`;
}

/** The rows a script gets under a plan, for a screen; the blocks escape and fold them. */
export function noticeRows(notices: readonly Notice[]): Row[] {
  return notices.map(([label, style, text, op]) => ({
    label: LABELS[label] ?? label,
    role: roleOf(style),
    text: wholeCommands(wordsOf(text, op)),
  }));
}

/** The deny and ask rules that a plan takes out, by name: one list for each file and kind (ADR-0014). */
export function ruleLists(ops: readonly PlanOp[]): Map<string, string[]> {
  const lists = new Map<string, string[]>();
  for (const { kind, path, entry = '', reason } of ops) {
    const [list] = DENY_OR_ASK_RULE.exec(entry) ?? [];
    if (list === undefined || kind !== 'delete' || reason === UNINSTALL_REASONS.forced) continue;
    const place = `${path} ${list.trimEnd()}`;
    lists.set(place, [...(lists.get(place) ?? []), entry.slice(list.length)]);
  }
  return lists;
}

const isGuard = ({ kind, entry = '' }: PlanOp): boolean =>
  kind === 'delete' && entry.startsWith('hooks.PreToolUse ');

/** Whether a plan takes out protection, a deny or ask rule or a hook that guards, so that No is picked before the yes. */
export function takesProtection(ops: readonly PlanOp[]): boolean {
  return ruleLists(ops).size > 0 || ops.some(isGuard);
}

/** Whether a plan takes out a guard or a deny rule, which only the safety part brings. */
export function takesGuards(ops: readonly PlanOp[]): boolean {
  const isDenyRule = ({ kind, entry = '' }: PlanOp): boolean =>
    kind === 'delete' && entry.startsWith('permissions.deny ');
  return ops.some((op) => isGuard(op) || isDenyRule(op));
}

/** What leaves with the protection, for a person: what no guard stops, what is not refused, what needs no yes. */
export function ruleRows(ops: readonly PlanOp[]): Row[] {
  const rules = [...ruleLists(ops)].map(([place, names]): Row => {
    const [file, list] = place.split(' permissions.');
    const lead = list === 'deny' ? 'No longer refused here' : 'No longer needs your yes here';
    const leave = names.length === 1 ? 'The rule leaves' : 'The rules leave';
    return { label: 'Rules', role: 'danger', text: `${lead}: ${names.join(', ')}. ${leave} ${file ?? ''}.` };
  });
  return [...guardRows(ops), ...rules];
}

const GUARDED: Readonly<Record<string, string>> = {
  'guard-bash': 'dangerous commands',
  'guard-secrets': 'passwords and keys in files',
};

function guardRows(ops: readonly PlanOp[]): Row[] {
  const names = ops
    .filter((op) => isGuard(op) && op.reason !== UNINSTALL_REASONS.forced)
    .map(({ entry = '' }) => entry.replace(/^.*\/|\.mjs$/g, ''));
  if (names.length === 0) return [];
  const work = [...new Set(names)].map((name) => GUARDED[name] ?? name);
  return [{ label: 'Guards', role: 'danger', text: `No longer stopped here: ${work.join(', ')}.` }];
}
