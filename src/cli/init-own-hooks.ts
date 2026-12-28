import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { type HookEvent, registeredEvents, type RegisteredEvents } from '../core/hook-events.js';
import { HOOK_EVENTS, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { PlanOp } from '../core/plan-types.js';
import { sidecarPath } from '../core/sidecar.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import type { InitRun, Planned } from './init-run.js';
import { settingsTextThroughLinks } from './project-files.js';

function registers(op: PlanOp, event: HookEvent): boolean {
  return (
    op.kind === 'mergeJson' && op.path === SETTINGS_FILE && op.entry?.startsWith(`hooks.${event} `) === true
  );
}

// Beside linked settings the kit's hooks wait in a sidecar for the user to take, instead of going into the file.
function plannedEvents(
  plan: Planned['plan'],
  brand: Brand,
): { events: readonly HookEvent[]; effect: string } {
  const sidecar = sidecarPath(SETTINGS_FILE, brand);
  const offered = plan.writes.get(sidecar);
  if (typeof offered === 'string') {
    const effect = `the kit's hooks in ${sidecar} are on the same events, so Claude Code would run both once you add them`;
    return { events: registeredEvents(offered, brand).kit, effect };
  }
  const events = HOOK_EVENTS.filter((event) => plan.ops.some((op) => registers(op, event)));
  const effect = "init keeps them and adds the kit's on the same events, so Claude Code would run both";
  return { events, effect };
}

/**
 * Warns before init writes when it puts the kit's hooks on events the project's own hooks already use, in
 * `.claude/settings.json` or `.claude/settings.local.json`, since Claude Code runs both (#45), or when it offers
 * them in a sidecar beside linked settings. It names the events and the files, never a command. An event the kit is
 * already on was in an earlier run's plan, so it is left out; nothing is said while `disableAllHooks` is on.
 */
export function ownHooksWarnings(
  { rootReal, brand }: Pick<InitRun, 'rootReal' | 'brand'>,
  { plan }: Pick<Planned, 'plan'>,
): string[] {
  const { events, effect } = plannedEvents(plan, brand);
  const eventsIn = (file: string): RegisteredEvents =>
    registeredEvents(settingsTextThroughLinks(path.join(rootReal, file)), brand);
  const shared = eventsIn(SETTINGS_FILE);
  const local = eventsIn(LOCAL_SETTINGS_FILE);
  if (local.disabled ?? shared.disabled) return [];
  const added = events.filter((event) => !shared.kit.includes(event));
  const placeOf = (file: string, { own }: RegisteredEvents): string[] => {
    const both = added.filter((event) => own.includes(event));
    return both.length === 0 ? [] : [`${file} (${both.join(', ')})`];
  };
  const places = [...placeOf(SETTINGS_FILE, shared), ...placeOf(LOCAL_SETTINGS_FILE, local)];
  if (places.length === 0) return [];
  return [
    `this project already has hooks of its own in ${places.join(' and ')}; ${effect}; remove any of yours that do the same job as the kit's`,
  ];
}
