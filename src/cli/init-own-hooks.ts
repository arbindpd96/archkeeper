import { type HookEvent, registeredEvents } from '../core/hook-events.js';
import { HOOK_EVENTS, SETTINGS_FILE } from '../core/manifest-schema.js';
import type { PlanOp } from '../core/plan-types.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import type { InitRun, Planned } from './init-run.js';
import { readSnapshot } from './project-files.js';

function registers(op: PlanOp, event: HookEvent): boolean {
  return (
    op.kind === 'mergeJson' && op.path === SETTINGS_FILE && op.entry?.startsWith(`hooks.${event} `) === true
  );
}

/**
 * Warns before init writes when it puts the kit's hooks on events the project's own hooks already use, in
 * `.claude/settings.json` or `.claude/settings.local.json`, since Claude Code runs both (#45). It names the events
 * and the files, never a command. An event the kit is already on was in an earlier run's plan, so it is left out.
 */
export function ownHooksWarnings(
  { rootReal, brand }: Pick<InitRun, 'rootReal' | 'brand'>,
  { plan }: Pick<Planned, 'plan'>,
): string[] {
  const planned = HOOK_EVENTS.filter((event) => plan.ops.some((op) => registers(op, event)));
  if (planned.length === 0) return [];
  const snapshot = readSnapshot(rootReal, [SETTINGS_FILE]);
  const eventsIn = (file: string): ReturnType<typeof registeredEvents> => {
    const state = snapshot.get(file);
    return registeredEvents(state?.kind === 'file' ? state.content : undefined, brand);
  };
  const before = eventsIn(SETTINGS_FILE).kit;
  const places = [SETTINGS_FILE, LOCAL_SETTINGS_FILE].flatMap((file) => {
    const { own } = eventsIn(file);
    const shared = planned.filter((event) => own.includes(event) && !before.includes(event));
    return shared.length === 0 ? [] : [`${file} (${shared.join(', ')})`];
  });
  if (places.length === 0) return [];
  return [
    `this project already has hooks of its own in ${places.join(' and ')}; init keeps them and adds the kit's on the same events, so Claude Code would run both; remove any of yours that do the same job as the kit's`,
  ];
}
