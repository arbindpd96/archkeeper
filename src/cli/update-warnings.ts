import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { failClosedScripts } from '../core/fail-closed.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { moduleOptions } from '../core/options.js';
import { GUARDS } from '../core/relaxed-rules.js';
import { type SafetyGap, safetyGaps } from '../core/safety-gaps.js';
import { agentNoteWarnings } from './agent-notes.js';
import { confirmApply, goOnWithoutGuards, guardsLeftOut } from './asking.js';
import { shownCommandWarnings } from './init-config-commands.js';
import { presetWarnings } from './permission-warnings.js';
import { takesGuards } from './plan-rows.js';
import { goOnWithChecks, newCheckWarnings } from './relaxed-checks.js';
import { screenFor } from './screen.js';
import type { StopAgreement } from './stop-agreement.js';
import { tableWarnings } from './tokens-table.js';
import { haltBeforeCommands, type Unasked } from './unasked-commands.js';
import { turnsGuardsOff, type UpdatePlanned, type UpdateRun } from './update-run.js';

/** What {@link gapWords} calls the settings file at the start of a problem, and the command that a fix runs. */
export interface GapNames {
  readonly settings: string;
  readonly update: string;
}

/** What is wrong with a safety gap, and what to do about it, as update and doctor word it. */
export function gapWords(
  gap: SafetyGap,
  brand: Brand,
  { settings, update }: GapNames,
): readonly [problem: string, fix: string] {
  const isGuard = !gap.key.startsWith('permissions.deny ');
  const what = `the safety ${isGuard ? 'guard' : 'deny rule'} ${gap.name}`;
  const optOut = `options.${GUARDS}.optOut in ${configPath(brand)}`;
  // The kit registers a guard only while its script is there and the kit's own, so that comes back first.
  const script = gap.key.slice(gap.key.indexOf(' ') + 1);
  const first = isGuard ? `run ${update} --restore ${script}, then ` : '';
  const orOut = `to put it back, or name it in ${optOut} to leave it out on purpose`;
  switch (gap.why) {
    case 'removed':
      return [
        `${what} is in removed[] of ${lockFilePath(brand)}, so update never adds it back`,
        `${first}run ${update} --restore ${SETTINGS_FILE} ${orOut}`,
      ];
    case 'disabled':
      return [
        `${settings} sets disableAllHooks, so ${what} never runs`,
        `remove that setting, or name the guard in ${optOut} to leave it out on purpose`,
      ];
    case 'changed':
      return [
        `${settings} registers ${what} otherwise than the kit writes it, so it may never run`,
        `undo that change, or delete that registration and run ${update} --restore ${SETTINGS_FILE}; to turn the guard off on purpose, name it in ${optOut}, which also stops update from updating its bundle`,
      ];
    case 'vouched':
      return [
        `${settings} registers ${what} as only the lock says the kit wrote it, not as this version writes it, so it may never run`,
        `see in git who changed it and the lock, then run ${update}, which writes it anew`,
      ];
    case 'shared':
      return [
        `${settings} holds a hook of yours in the same group as ${what}; the guard runs, but update leaves that group as it is`,
        'better move your hook into a group of its own',
      ];
    case 'missing':
      return [`${settings} lacks ${what}`, `${first}run ${update} --restore ${SETTINGS_FILE} ${orOut}`];
    case 'unlisted':
      return [`${settings} lacks ${what}`, `${first}run ${update} ${orOut}`];
  }
}

/** Each safety deny rule or guard these settings lack, turn off or change, unless optOut names it (ADR-0014). */
export function gapsIn(
  run: UpdateRun,
  planned: UpdatePlanned,
  settings: string | undefined,
  lock: Lock,
): SafetyGap[] {
  const safety = run.session.catalog.modules.get(GUARDS)?.manifest;
  if (safety === undefined || !planned.modules.includes(GUARDS)) return [];
  const options = moduleOptions(planned.options, safety);
  const failClosed = failClosedIn(run, planned);
  return safetyGaps({ safety, options, failClosed, settings, lock }, run.brand);
}

/** The guards the planned modules register with `onFailure: "block"` (ADR-0023). */
export function failClosedIn(run: UpdateRun, planned: UpdatePlanned): ReadonlySet<string> {
  const kits = planned.modules.flatMap((id) => run.session.catalog.modules.get(id) ?? []);
  return failClosedScripts(
    kits.map((kit) => kit.manifest),
    planned.options,
  );
}

// Leaving the whole module out has its own warning. Only a --restore of another path leaves a registration that an
// earlier kit wrote, which the next update writes anew.
function gapWarnings(run: UpdateRun, planned: UpdatePlanned): string[] {
  const all = gapsIn(run, planned, planned.settings, planned.plan.lock);
  const gaps = all.filter(({ why }) => why !== 'vouched');
  const names = { settings: SETTINGS_FILE, update: 'update' };
  return gaps.map((gap) => gapWords(gap, run.brand, names).join('; '));
}

// What the config leaves out and this run takes out; guards that are gone already are no news. --restore removes nothing.
function leftOut(run: UpdateRun, planned: UpdatePlanned): readonly [guards: string[], optedOut: string[]] {
  if (run.flags.restore !== undefined) return [[], []];
  const guards = takesGuards(planned.plan.ops) ? guardsLeftOut(planned.next.config) : [];
  return [guards, [...planned.optedOut]];
}

// The question of `parts off safety` names the guards itself, below what leaves with them.
const saysItself = (run: UpdateRun, asks: boolean): boolean => asks && turnsGuardsOff(run);

function leftOutWarnings(run: UpdateRun, planned: UpdatePlanned, asks: boolean): string[] {
  const config = configPath(run.brand);
  const [lost, optedOut] = leftOut(run, planned);
  const guards = saysItself(run, asks) ? [] : lost;
  const what = run.choice === undefined ? 'update' : 'this run';
  const why = turnsGuardsOff(run)
    ? 'this turns off the guards and deny rules for everybody who uses this project, once you commit it'
    : `modules.remove in ${config} leaves out ${guards.join(', ')}, so ${what} removes the guards and deny rules it installed that you did not change, for everyone who runs update with this config`;
  return [
    ...(guards.length === 0 ? [] : [why]),
    ...(optedOut.length === 0
      ? []
      : [
          `optOut in ${config} leaves out ${optedOut.join(', ')}, so ${what} removes these protections for everyone who runs update with this config`,
        ]),
  ];
}

/** The warnings update prints under its plan on every run: safety gaps first, then what the hooks would run. */
export function updateWarnings(
  run: UpdateRun,
  planned: UpdatePlanned,
  agreement: StopAgreement | undefined,
  asks: boolean,
): string[] {
  return [
    ...leftOutWarnings(run, planned, asks),
    ...(run.flags.restore === undefined
      ? presetWarnings(run, planned, screenFor(run.session) !== undefined)
      : []),
    ...newCheckWarnings(run, planned, false),
    ...gapWarnings(run, planned),
    ...shownCommandWarnings(planned, run.brand, agreement, asks),
    ...agentNoteWarnings(run, planned),
    ...(run.flags.restore === undefined ? tableWarnings(run, planned) : []),
  ];
}

/**
 * Asks before update writes: about guards it would take out, commands the hooks would run, then for the yes.
 * It also asks about check commands that would newly run without a prompt, which no scripted update may add.
 * `confirm` asks for that last yes, which a screen words itself.
 */
export async function goAheadUpdate(
  run: UpdateRun,
  planned: UpdatePlanned,
  unasked: Unasked | undefined,
  confirm = () => confirmApply(run.asking, run.command),
): Promise<boolean> {
  const [guards, optedOut] = leftOut(run, planned);
  const unnamed = saysItself(run, run.asking.interactive) ? optedOut : [...guards, ...optedOut];
  if (!(await goOnWithoutGuards(run.asking, unnamed))) return false;
  if (!(await goOnWithChecks(run, planned, false))) return false;
  if ((await haltBeforeCommands(run, unasked)) !== undefined) return false;
  return confirm();
}
