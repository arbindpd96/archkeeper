import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { failClosedScripts } from '../core/fail-closed.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { moduleOptions } from '../core/options.js';
import { type SafetyGap, safetyGaps } from '../core/safety-gaps.js';
import { agentNoteWarnings } from './agent-notes.js';
import { confirmApply, goOnWithoutGuards, guardsLeftOut } from './init-answers.js';
import { askedCommandWarnings, goOnWithCommands, shownCommandWarnings } from './init-config-commands.js';
import { presetWarnings } from './permission-warnings.js';
import { goOnWithChecks, newCheckWarnings } from './relaxed-checks.js';
import type { StopAgreement } from './stop-agreement.js';
import { tableWarnings } from './tokens-table.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

/** The module that holds the guards and deny rules. */
export const SAFETY = 'safety';

/** What is wrong with a safety gap, and what to do about it, as update and doctor word it. */
export function gapWords(gap: SafetyGap, brand: Brand): readonly [problem: string, fix: string] {
  const isGuard = !gap.key.startsWith('permissions.deny ');
  const what = `the safety ${isGuard ? 'guard' : 'deny rule'} ${gap.name}`;
  const optOut = `options.${SAFETY}.optOut in ${configPath(brand)}`;
  // The kit registers a guard only while its script is there and the kit's own, so that comes back first.
  const script = gap.key.slice(gap.key.indexOf(' ') + 1);
  const first = isGuard ? `run update --restore ${script}, then ` : '';
  const orOut = `to put it back, or name it in ${optOut} to leave it out on purpose`;
  switch (gap.why) {
    case 'removed':
      return [
        `${what} is in removed[] of ${lockFilePath(brand)}, so update never adds it back`,
        `${first}run update --restore ${SETTINGS_FILE} ${orOut}`,
      ];
    case 'disabled':
      return [
        `${SETTINGS_FILE} sets disableAllHooks, so ${what} never runs`,
        `remove that setting, or name the guard in ${optOut} to leave it out on purpose`,
      ];
    case 'changed':
      return [
        `${SETTINGS_FILE} registers ${what} otherwise than the kit writes it, so it may never run`,
        `undo that change, or delete that registration and run update --restore ${SETTINGS_FILE}; to turn the guard off on purpose, name it in ${optOut}, which also stops update from updating its bundle`,
      ];
    case 'vouched':
      return [
        `${SETTINGS_FILE} registers ${what} as only the lock says the kit wrote it, not as this version writes it, so it may never run`,
        `see in git who changed it and the lock, then run update, which writes it anew`,
      ];
    case 'shared':
      return [
        `${SETTINGS_FILE} holds a hook of yours in the same group as ${what}; the guard runs, but update leaves that group as it is`,
        'better move your hook into a group of its own',
      ];
    case 'missing':
      return [`${SETTINGS_FILE} lacks ${what}`, `${first}run update --restore ${SETTINGS_FILE} ${orOut}`];
    case 'unlisted':
      return [`${SETTINGS_FILE} lacks ${what}`, `${first}run update ${orOut}`];
  }
}

/**
 * Each safety deny rule and guard that these settings lack or the lock's `removed[]` lists, and each guard they turn
 * off or change, unless optOut names it (ADR-0014), while the module is selected.
 */
export function gapsIn(
  run: UpdateRun,
  planned: UpdatePlanned,
  settings: string | undefined,
  lock: Lock,
): SafetyGap[] {
  const safety = run.session.catalog.modules.get(SAFETY)?.manifest;
  if (safety === undefined || !planned.modules.includes(SAFETY)) return [];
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
  return gaps.map((gap) => gapWords(gap, run.brand).join('; '));
}

// What the config leaves out, which update removes; --restore removes nothing, so it has no such warning or question.
function leftOut(run: UpdateRun, planned: UpdatePlanned): readonly [guards: string[], optedOut: string[]] {
  if (run.flags.restore !== undefined) return [[], []];
  return [guardsLeftOut(planned.next.config), [...planned.optedOut]];
}

function leftOutWarnings(run: UpdateRun, planned: UpdatePlanned): string[] {
  const config = configPath(run.brand);
  const [guards, optedOut] = leftOut(run, planned);
  const what = run.choice === undefined ? 'update' : 'this run';
  return [
    ...(guards.length === 0
      ? []
      : [
          `modules.remove in ${config} leaves out ${guards.join(', ')}, so ${what} removes the guards and deny rules it installed that you did not change, for everyone who runs update with this config`,
        ]),
    ...(optedOut.length === 0
      ? []
      : [
          `optOut in ${config} leaves out ${optedOut.join(', ')}, so ${what} removes these protections for everyone who runs update with this config`,
        ]),
  ];
}

/**
 * The warnings update prints under its plan on every run (#40, ADR-0014, ADR-0015): guard modules the config leaves
 * out and optOut entries the lock does not record yet, unless `--restore` runs; each safety deny rule or guard the
 * settings lack, turn off or change, or removed[] lists, unless optOut names it; then init's warnings about what the
 * hooks would run without asking: the config's commands, the tools a repository ships in `node_modules` or `.venv`,
 * and the sandbox; then the one about agents' notes that the kit's `.gitignore` block stops a team from sharing, and
 * the one about a token file that cannot be read.
 */
export function updateWarnings(
  run: UpdateRun,
  planned: UpdatePlanned,
  agreement: StopAgreement | undefined,
): string[] {
  return [
    ...leftOutWarnings(run, planned),
    ...(run.flags.restore === undefined ? presetWarnings(run, planned) : []),
    ...newCheckWarnings(run, planned, false),
    ...gapWarnings(run, planned),
    ...shownCommandWarnings(planned, run.brand, agreement),
    ...agentNoteWarnings(run, planned),
    ...(run.flags.restore === undefined ? tableWarnings(run, planned) : []),
  ];
}

/**
 * Asks before update writes, as init does: about the guards and optOut entries it would take out, the check commands
 * that would newly run without a prompt, which no scripted update may add, then the commands the hooks would run, each defaulting to no on a terminal, then for the yes, which a scripted run gives with --yes.
 */
export async function goAheadUpdate(
  run: UpdateRun,
  planned: UpdatePlanned,
  agreement: StopAgreement | undefined,
): Promise<boolean> {
  if (!(await goOnWithoutGuards(run.asking, leftOut(run, planned).flat()))) return false;
  if (!(await goOnWithChecks(run, planned, false))) return false;
  const commands = askedCommandWarnings(planned, run.brand, agreement);
  if (!(await goOnWithCommands(run.asking, commands))) return false;
  return confirmApply(run.asking, run.command);
}
