import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { rejectPath } from '../core/merge3/reject-text.js';
import { withoutHelpers } from '../core/parts.js';
import { type Fate, fateOf } from '../core/plan-summary.js';
import type { DroppedModule } from '../core/resolve.js';
import { sidecarPath } from '../core/sidecar.js';
import { NO_LANGUAGE, shownLanguages } from '../core/stack-profile.js';
import { mark } from './look/banner.js';
import { point, type Row, rows } from './look/blocks.js';
import { fold, page, shortened, toned } from './look/lines.js';
import type { Role, Theme } from './look/theme.js';
import { goneModules, newModules } from './module-news.js';
import { PART_LINES } from './part-lines.js';
import { strictRows } from './permission-warnings.js';
import { formatLines } from './plan-lines.js';
import { countOf, noticeRows, recordRow, ruleRows, someOf, YOURS } from './plan-rows.js';
import type { Planned } from './run.js';
import { shortFolder } from './screen.js';
import { type Notice, plannedPaths, replacedHooks, updateNotices } from './update-report.js';
import { turnsGuardsOff, type UpdatePlanned, type UpdateRun } from './update-run.js';
import { versionNews } from './version-news.js';

const LONGEST_VERSION = 20;

const HEADS: Readonly<Record<Fate, { readonly label: string; readonly role: Role }>> = {
  new: { label: 'New', role: 'done' },
  changed: { label: 'Changed', role: 'done' },
  both: { label: 'Both', role: 'look' },
  beside: { label: 'Kept', role: 'look' },
  gone: { label: 'Gone', role: 'danger' },
  conflict: { label: 'Conflict', role: 'danger' },
  same: { label: 'As it is', role: 'quiet' },
};
const REPLACED = { label: 'Replaced', role: 'done' } as const;

/**
 * The plan of an update: what its version brings, and how many files are new, changed or gone.
 * All that concerns the person's own stands there by name.
 */
export function updatePage(theme: Theme, run: UpdateRun, planned: UpdatePlanned): string {
  const verbose = run.flags.verbose === true;
  const news = versionNews(run, planned).flatMap((text) => point(theme, text));
  return page(
    head(theme, run, planned),
    news.length === 0 ? [] : [...fold(theme, toned('strong', 'What is new')), ...news],
    verbose ? everyFile(theme, run, planned) : rows(theme, shortRows(theme, run, planned)),
    formatLines(planned, run.brand).flatMap((line) => fold(theme, line.trim())),
  );
}

function head(theme: Theme, run: UpdateRun, { from }: UpdatePlanned): string[] {
  const to = run.kit.version;
  const before = from === null || from === to ? '' : shortened(theme, from, LONGEST_VERSION);
  const same = run.choice === undefined ? to : shortFolder(theme, path.basename(run.root));
  const about = before === '' ? same : `${before} ${theme.signs.next} ${to}`;
  return mark(theme, run.command, about, run.brand);
}

function shortRows(theme: Theme, run: UpdateRun, planned: UpdatePlanned): Row[] {
  const paths = plannedPaths(planned);
  const replaced = replacedHooks(planned, run.brand);
  const files = (fate: Fate): string[] =>
    paths
      .filter((summary) => fateOf(summary) === fate && !replaced.has(summary.path))
      .map(({ path }) => path);
  const notices = updateNotices(run, planned);
  const kept = notices.flatMap(([label, , , op]) => (label === 'kept' && op !== undefined ? [op.path] : []));
  const yours = [...new Set([...files('beside'), ...kept])];
  const counted = (fate: Fate, words: string, named?: readonly string[]): Row[] => {
    const count = (named ?? files(fate)).length;
    const names = named === undefined ? '' : `: ${someOf(theme, named)}`;
    return count === 0 ? [] : [{ ...HEADS[fate], text: `${countOf(count)}${words}${names}` }];
  };
  const ours = [
    ...counted('new', ''),
    ...counted('changed', ''),
    ...replacedRows(replaced.size),
    ...counted('gone', ` that ${run.brand.displayName} no longer needs`),
    ...leftOutRows(goneModules(run, planned)),
  ];
  const named = [
    ...counted('both', ' changed by you and by us, put together', files('both')),
    ...counted('beside', ` you changed, left as ${yours.length === 1 ? 'it is' : 'they are'}`, yours),
    ...conflictRows(planned, files('conflict')),
    ...screenRows(
      planned,
      notices.filter(([label]) => label !== 'kept'),
    ),
  ];
  return [
    ...ours,
    ...named,
    ...lastRows(run, planned),
    ...(ours.length > 0 && named.length === 0 ? [YOURS] : []),
    ...recordRows(run.brand, planned.written),
  ];
}

const ITS_WORK = ['its work', 'the work of both'];

// A hook that goes could look like protection that goes, so the row says what does its work now.
function replacedRows(hooks: number): Row[] {
  if (hooks === 0) return [];
  const work = ITS_WORK[hooks - 1] ?? `the work of all ${String(hooks)}`;
  return [{ ...REPLACED, text: `${String(hooks)} of our hooks, by one that does ${work}` }];
}

// What both lists end with. A --restore puts one file back, so it says nothing of the preset.
function lastRows(run: UpdateRun, planned: UpdatePlanned): Row[] {
  return [
    ...teamRows(run),
    ...(run.flags.restore === undefined ? strictRows(run, planned) : []),
    ...partRows(run, planned),
  ];
}

// A script gets each rule that goes as a row that `removes`; a screen says what that means.
function screenRows({ plan }: UpdatePlanned, notices: readonly Notice[]): Row[] {
  return [...noticeRows(notices.filter(([label]) => label !== 'removes')), ...ruleRows(plan.ops)];
}

// Without git, or in a folder it ignores, no commit reaches anybody else.
function teamRows(run: UpdateRun): Row[] {
  if (!turnsGuardsOff(run)) return [];
  const git = run.session.context.gitState(run.rootReal);
  if (git === 'not-a-repo' || git === 'ignored') return [];
  return [{ label: 'Team', role: 'look', text: 'off for everybody once you commit' }];
}

// Each conflict by name, since the person has to settle it.
function conflictRows({ plan }: UpdatePlanned, files: readonly string[]): Row[] {
  return files.map((file) => {
    const reject = rejectPath(file);
    const where = plan.writes.has(reject) ? `; ours go to ${reject}` : '; both are kept in it';
    return {
      ...HEADS.conflict,
      text: `${file}: you and the update changed the same line${where}`,
    };
  });
}

function partRows(run: UpdateRun, planned: UpdatePlanned): Row[] {
  return newModules(run, planned).map(({ id, description }) => ({
    label: 'New part',
    role: 'done',
    text: `${id}, ${PART_LINES[id] ?? description}`,
  }));
}

function recordRows({ stateDir }: Brand, written: readonly string[]): Row[] {
  return written.some((file) => file.startsWith(`${stateDir}/`)) ? [recordRow(stateDir)] : [];
}

/** What a plan writes for the kit itself, its config by name: for a list of every file. */
export function stateRows({ brand }: Pick<UpdateRun, 'brand'>, { written }: Pick<Planned, 'written'>): Row[] {
  const config = configPath(brand);
  const inState = written.some((file) => file !== config && file.startsWith(`${brand.stateDir}/`));
  const also = [
    ...(written.includes(config) ? [config] : []),
    ...(inState ? [`what ${brand.displayName} wrote down`] : []),
  ];
  return also.length === 0 ? [] : [{ label: 'Also', text: also.join(', and ') }];
}

/**
 * The parts a plan leaves out and why, then each of its files with what happens to it.
 * `replaced` names the hooks whose work another one does from then on.
 */
export function fileRows(
  { plan, dropped }: Pick<UpdatePlanned, 'plan' | 'dropped'>,
  brand: Brand,
  replaced: ReadonlySet<string> = new Set(),
): Row[] {
  const files = plannedPaths({ plan }).map((summary): Row => {
    const fate = fateOf(summary);
    if (replaced.has(summary.path)) {
      return { ...REPLACED, text: `${summary.path}: now in turn-checks.mjs` };
    }
    const beside = summary.ops.some((op) => op.kind === 'sidecar')
      ? `; ours goes to ${sidecarPath(summary.path, brand)}`
      : '';
    const both = fate === 'both' ? ': your changes and ours' : '';
    return { ...HEADS[fate], text: `${summary.path}${beside}${both}` };
  });
  return [...leftOutRows(dropped), ...files];
}

function leftOutRows(dropped: readonly DroppedModule[]): Row[] {
  return dropped.map(({ id, reason }) => ({ label: 'Left out', text: `${id}: it ${reason}` }));
}

/** Every file of the plan with what happens to it, and everything the short plan leaves out. */
export function everyFile(theme: Theme, run: UpdateRun, planned: UpdatePlanned): string[] {
  const { next, stack, modules } = planned;
  return rows(theme, [
    { label: 'Size', text: next.config.preset },
    { label: 'Found', text: shownLanguages(stack, planned.profile) || NO_LANGUAGE },
    { label: 'Parts', text: withoutHelpers(modules, run.session.catalog).join(', ') },
    ...fileRows(planned, run.brand, replacedHooks(planned, run.brand)),
    ...screenRows(planned, updateNotices(run, planned)),
    ...lastRows(run, planned),
    ...stateRows(run, planned),
  ]);
}
