import type { Brand } from '../core/brand.js';
import { UsageError } from '../core/errors.js';
import { CONFLICT_STYLES, type ConflictStyle } from '../core/merge3/merge-step.js';
import { rejectPath } from '../core/merge3/reject-text.js';
import { pendingSidecars } from '../core/plan-summary.js';
import { escapeUnprintable, quoted } from '../core/text.js';
import { SIDECAR_MEANING, sidecarLines, stepLines } from './init-report.js';
import type { UpdatePlanned } from './update-run.js';

/** What waits for the user once a plan is applied, from this run or an earlier one; any of it makes update exit 2. */
export interface Waiting {
  readonly sidecars: readonly string[];
  /** The files with a conflict marked in them, and the `.rej` files with the kit's side of one. */
  readonly conflicts: readonly string[];
  /** The command of the kit's resolve skill, which the advice on a conflict then names; none where it is missing. */
  readonly resolveCommand: string | undefined;
}

type Settled = Pick<UpdatePlanned, 'modules' | 'next' | 'plan'>;

const REJECT_SUFFIX = rejectPath('');
const RESOLVE = 'resolve';
const RESOLVE_SKILL = `.claude/skills/${RESOLVE}/SKILL.md`;

function resolveCommand({ modules, next, plan }: Settled, brand: Brand): string | undefined {
  if (next.config.skills === 'plugin') {
    return modules.includes(RESOLVE) ? `/${brand.pluginName}:${RESOLVE}` : undefined;
  }
  // A skill the user deleted has no lock entry, and one of their own that the kit never wrote has no base.
  return typeof plan.lock.files.get(RESOLVE_SKILL)?.base === 'string' ? `/${RESOLVE}` : undefined;
}

/** Everything a plan leaves waiting for the user. */
export function waitingAfter(planned: Settled, brand: Brand): Waiting {
  const { plan } = planned;
  return {
    sidecars: pendingSidecars(plan, brand),
    conflicts: plan.conflicts ?? [],
    resolveCommand: resolveCommand(planned, brand),
  };
}

/** The warning for files that keep a conflict once the kit stops writing what holds it, since no later check finds it. */
export function leftConflictWarnings({ leftConflicts: files = [] }: UpdatePlanned['plan']): string[] {
  if (files.length === 0) return [];
  const [holds, each] = files.length === 1 ? ['holds', 'it'] : ['hold', 'each'];
  return [
    `${files.join(', ')} still ${holds} a conflict in text the kit no longer writes, so update --check does not ` +
      `report it: keep what you want of ${each} and delete the <<<<<<<, |||||||, ======= and >>>>>>> lines`,
  ];
}

/** Whether a waiting file is a `.rej` file, which Claude Code never loads, and not a file with markers in it. */
export function isReject(file: string): boolean {
  return file.endsWith(REJECT_SUFFIX);
}

/** Reads `--conflict`, refusing any style but the two there are. */
export function conflictStyle(given: string): ConflictStyle {
  const style = CONFLICT_STYLES.find((one) => one === given);
  if (style !== undefined) return style;
  throw new UsageError({
    file: '--conflict',
    location: quoted(given),
    problem: 'is no way to leave a conflict',
    hint: `pass ${CONFLICT_STYLES.join(' or ')}`,
  });
}

function listed(files: readonly string[], advice: readonly string[]): string[] {
  if (files.length === 0) return [];
  return [...files.map((file) => `  ${escapeUnprintable(file)}`), ...advice];
}

const withSkill = (command: string): string => `by hand or with ${command} in Claude Code`;

function conflictLines(conflicts: readonly string[], brand: Brand): string[] {
  const lock = `${escapeUnprintable(brand.stateDir)}/lock.json`;
  return [
    ...listed(
      conflicts.filter((file) => !isReject(file)),
      [
        '  Keep what you want of each conflict, delete its <<<<<<<, |||||||, ======= and >>>>>>> lines,',
        `  and commit the file together with ${lock}.`,
      ],
    ),
    ...listed(conflicts.filter(isReject), [
      '  Take the kit changes you want from each into the file beside it, delete the .rej file,',
      `  and commit the change together with ${lock}.`,
    ]),
  ];
}

/** What waits, as `--check` and a run with nothing to change list it: each heading with its files and how to go on. */
export function waitingLines(waiting: Waiting, brand: Brand, lead: string): string[] {
  const { sidecars, conflicts, resolveCommand: command } = waiting;
  const how = command === undefined ? '' : `, ${withSkill(command)}`;
  const count = (files: readonly string[], one: string, many: string): string =>
    `${String(files.length)} ${files.length === 1 ? one : many}`;
  return [
    ...(sidecars.length === 0
      ? []
      : [
          `${lead} ${count(sidecars, 'sidecar waits', 'sidecars wait')} for review (${SIDECAR_MEANING}):`,
          ...sidecarLines(sidecars, brand),
        ]),
    ...(conflicts.length === 0
      ? []
      : [
          `${lead} ${count(conflicts, 'file holds', 'files hold')} a conflict for you to resolve${how}:`,
          ...conflictLines(conflicts, brand),
        ]),
  ];
}

/** The Next steps of an update that wrote something: the conflicts first, then the sidecars and the numbered steps. */
export function updateStepLines(waiting: Waiting, steps: readonly string[], brand: Brand): string[] {
  const { sidecars, conflicts, resolveCommand: command } = waiting;
  const [title = '', ...rest] = stepLines(sidecars, steps, brand);
  if (conflicts.length === 0) return [title, ...rest];
  const heading =
    command === undefined
      ? '  Resolve the conflicts, where you and the kit changed the same lines:'
      : `  Resolve the lines you and the kit both changed, ${withSkill(command)}:`;
  return [title, heading, ...conflictLines(conflicts, brand), ...rest];
}
