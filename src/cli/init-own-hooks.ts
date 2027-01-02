import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { WORDS } from '../core/command-words.js';
import { type HookEvent, registeredEvents, type RegisteredEvents } from '../core/hook-events.js';
import { HOOK_EVENTS, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { PlanOp } from '../core/plan-types.js';
import { sidecarPath } from '../core/sidecar.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { settingsTextThroughLinks } from './project-files.js';
import type { Planned, Run } from './run.js';

function registers(op: PlanOp, event: HookEvent): boolean {
  return (
    op.kind === 'mergeJson' && op.path === SETTINGS_FILE && op.entry?.startsWith(`hooks.${event} `) === true
  );
}

// Beside linked settings the kit's hooks wait in a sidecar for the user to take, instead of going into the file.
function plannedEvents(
  plan: Planned['plan'],
  brand: Brand,
): { events: readonly HookEvent[]; sidecar?: string } {
  const sidecar = sidecarPath(SETTINGS_FILE, brand);
  const offered = plan.writes.get(sidecar);
  if (typeof offered === 'string') return { events: registeredEvents(offered, brand).kit, sidecar };
  return { events: HOOK_EVENTS.filter((event) => plan.ops.some((op) => registers(op, event))) };
}

type Place = Pick<Run, 'rootReal' | 'brand'>;

/** Each settings file with the events that both its own hooks and the new ones of the kit are on. */
interface SharedEvents {
  readonly places: readonly string[];
  /** Where the kit's hooks wait to be added, beside settings it cannot write into. */
  readonly sidecar?: string;
}

// An event the kit is already on was named in an earlier run.
function sharedEvents({ rootReal, brand }: Place, { plan }: Pick<Planned, 'plan'>): SharedEvents | undefined {
  const { events, ...where } = plannedEvents(plan, brand);
  const eventsIn = (file: string): RegisteredEvents =>
    registeredEvents(settingsTextThroughLinks(path.join(rootReal, file)), brand);
  const shared = eventsIn(SETTINGS_FILE);
  const local = eventsIn(LOCAL_SETTINGS_FILE);
  if (local.disabled ?? shared.disabled) return undefined;
  const added = events.filter((event) => !shared.kit.includes(event));
  const placeOf = (file: string, { own }: RegisteredEvents): string[] => {
    const both = added.filter((event) => own.includes(event));
    return both.length === 0 ? [] : [`${file} (${both.join(', ')})`];
  };
  const places = [...placeOf(SETTINGS_FILE, shared), ...placeOf(LOCAL_SETTINGS_FILE, local)];
  return places.length === 0 ? undefined : { places, ...where };
}

/**
 * Warns of events that the project's own hooks use too, since Claude Code runs both.
 * It names events and files, never a command.
 */
export function ownHooksWarnings(run: Place, planned: Pick<Planned, 'plan'>): string[] {
  const found = sharedEvents(run, planned);
  if (found === undefined) return [];
  const effect =
    found.sidecar === undefined
      ? `${WORDS.setup} keeps them and adds the kit's on the same events, so Claude Code would run both`
      : `the kit's hooks in ${found.sidecar} are on the same events, so Claude Code would run both once you add them`;
  return [
    `this project already has hooks of its own in ${found.places.join(' and ')}; ${effect}; remove any of yours that do the same job as the kit's`,
  ];
}

/** The same as {@link ownHooksWarnings} for a row of the plan that a person reads. */
export function ownHooksRow(run: Place, planned: Pick<Planned, 'plan'>): string | undefined {
  const found = sharedEvents(run, planned);
  if (found === undefined) return undefined;
  const added = found.sidecar === undefined ? '' : ' once you add them';
  return (
    `yours in ${found.places.join(' and ')} stay, and ours run beside them${added}. ` +
    'Remove any of yours that do the same.'
  );
}
