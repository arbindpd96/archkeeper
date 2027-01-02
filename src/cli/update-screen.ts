import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { rejectPath } from '../core/merge3/reject-text.js';
import type { PathSummary } from '../core/plan-summary.js';
import { stackNames } from '../core/schema-parts.js';
import { sidecarPath } from '../core/sidecar.js';
import { NO_LANGUAGE } from '../core/stack-profile.js';
import { mark } from './look/banner.js';
import { type Row, rows } from './look/blocks.js';
import { fold, page, shortened } from './look/lines.js';
import type { Role, Theme } from './look/theme.js';
import { newModules } from './module-news.js';
import { PART_LINES } from './part-lines.js';
import { formatLines } from './plan-lines.js';
import { countOf, noticeRows, ruleRows, someOf } from './plan-rows.js';
import type { Planned } from './run.js';
import { type Notice, plannedPaths, updateNotices } from './update-report.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

const LONGEST_VERSION = 20;

type Fate = 'New' | 'Changed' | 'Both' | 'Kept' | 'Gone' | 'Conflict' | 'As it is';

const ROLES: Readonly<Record<Fate, Role>> = {
  New: 'done',
  Changed: 'done',
  Both: 'look',
  Kept: 'look',
  Gone: 'danger',
  Conflict: 'danger',
  'As it is': 'quiet',
};

function fateOf({ writes }: UpdatePlanned['plan'], { path, group, ops }: PathSummary): Fate {
  const has = (kind: PathSummary['ops'][number]['kind']): boolean => ops.some((op) => op.kind === kind);
  if (has('conflict')) return 'Conflict';
  if (has('sidecar')) return 'Kept';
  if (group === 'skip') return 'As it is';
  if (writes.get(path) === null) return 'Gone';
  if (has('merge')) return 'Both';
  return group === 'create' ? 'New' : 'Changed';
}

/** The plan of an update: how many files are new, changed or gone, and by name all that concerns the person's own. */
export function updatePage(theme: Theme, run: UpdateRun, planned: UpdatePlanned): string {
  const verbose = run.flags.verbose === true;
  return page(
    head(theme, run, planned),
    verbose ? everyFile(theme, run, planned) : rows(theme, shortRows(theme, run, planned)),
    formatLines(planned, run.brand).flatMap((line) => fold(theme, line.trim())),
  );
}

function head(theme: Theme, run: UpdateRun, { from }: UpdatePlanned): string[] {
  const to = run.kit.version;
  const before = from === null || from === to ? '' : shortened(theme, from, LONGEST_VERSION);
  const about = before === '' ? to : `${before} ${theme.signs.next} ${to}`;
  return mark(theme, run.command, about, run.brand);
}

function shortRows(theme: Theme, run: UpdateRun, planned: UpdatePlanned): Row[] {
  const fates = plannedPaths(planned).map(
    (summary) => [summary.path, fateOf(planned.plan, summary)] as const,
  );
  const files = (fate: Fate): string[] => fates.flatMap(([file, one]) => (one === fate ? [file] : []));
  const notices = updateNotices(run, planned);
  const kept = planned.plan.ops.filter((op) => isKept(notices, op.path, op.entry)).map((op) => op.path);
  const yours = [...new Set([...files('Kept'), ...kept])];
  const counted = (fate: Fate, paths: readonly string[], words: string, names = false): Row[] =>
    paths.length === 0
      ? []
      : [
          {
            label: fate,
            role: ROLES[fate],
            text: `${countOf(paths.length)}${words}${names ? `: ${someOf(theme, paths)}` : ''}`,
          },
        ];
  return [
    ...counted('New', files('New'), ''),
    ...counted('Changed', files('Changed'), ''),
    ...counted('Gone', files('Gone'), ` that ${run.brand.displayName} no longer needs`),
    ...counted('Both', files('Both'), ' changed by you and by us, put together', true),
    ...counted('Kept', yours, ` you changed, left as ${yours.length === 1 ? 'it is' : 'they are'}`, true),
    ...conflictRows(planned, files('Conflict')),
    ...screenRows(
      planned,
      notices.filter(([label]) => label !== 'kept'),
    ),
    ...partRows(run, planned),
    ...stateRows(run, planned),
  ];
}

function isKept(notices: readonly Notice[], path: string, entry: string | undefined): boolean {
  const lead = `${entry === undefined ? path : `${path} ${entry}`}: `;
  return notices.some(([label, , text]) => label === 'kept' && text.startsWith(lead));
}

// A script gets each rule that goes as a row that `removes`; a screen says what that means.
function screenRows({ plan }: UpdatePlanned, notices: readonly Notice[]): Row[] {
  return [...noticeRows(notices.filter(([label]) => label !== 'removes')), ...ruleRows(plan.ops)];
}

// Each conflict by name, since the person has to settle it.
function conflictRows({ plan }: UpdatePlanned, files: readonly string[]): Row[] {
  return files.map((file) => {
    const reject = rejectPath(file);
    const where = plan.writes.has(reject) ? `; ours go to ${reject}` : '; both are kept in it';
    return {
      label: 'Conflict',
      role: 'danger',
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

/** What a plan writes for the kit itself: its config and its records. */
export function stateRows({ brand }: Pick<UpdateRun, 'brand'>, { written }: Pick<Planned, 'written'>): Row[] {
  const config = configPath(brand);
  const inState = written.some((file) => file !== config && file.startsWith(`${brand.stateDir}/`));
  const also = [
    ...(written.includes(config) ? [config] : []),
    ...(inState ? [`what ${brand.displayName} wrote down`] : []),
  ];
  return also.length === 0 ? [] : [{ label: 'Also', text: also.join(', and ') }];
}

/** The parts a plan leaves out and why, then each of its files with what happens to it. */
export function fileRows({ plan, dropped }: Pick<UpdatePlanned, 'plan' | 'dropped'>, brand: Brand): Row[] {
  const files = plannedPaths({ plan }).map((summary): Row => {
    const fate = fateOf(plan, summary);
    const beside = summary.ops.some((op) => op.kind === 'sidecar')
      ? `; ours goes to ${sidecarPath(summary.path, brand)}`
      : '';
    const both = fate === 'Both' ? ': your changes and ours' : '';
    return { label: fate, role: ROLES[fate], text: `${summary.path}${beside}${both}` };
  });
  return [...dropped.map(({ id, reason }) => ({ label: 'Left out', text: `${id}: it ${reason}` })), ...files];
}

/** Every file of the plan with what happens to it, and everything the short plan leaves out. */
export function everyFile(theme: Theme, run: UpdateRun, planned: UpdatePlanned): string[] {
  const { next, stack, modules } = planned;
  return rows(theme, [
    { label: 'Size', text: next.config.preset },
    { label: 'Found', text: stackNames(stack) || NO_LANGUAGE },
    { label: 'Parts', text: modules.join(', ') },
    ...fileRows(planned, run.brand),
    ...screenRows(planned, updateNotices(run, planned)),
    ...partRows(run, planned),
    ...stateRows(run, planned),
  ]);
}
