import { npxLine } from '../core/command-words.js';
import { partsOf } from '../core/parts.js';
import type { DroppedModule } from '../core/resolve.js';
import { escapeUnprintable } from '../core/text.js';
import type { Said } from './screen.js';
import type { ModuleChoice, UpdatePlanned, UpdateRun } from './update-run.js';

/** A module and what it does, in the one line its manifest has. */
interface ModuleNews {
  readonly id: string;
  readonly description: string;
}

/**
 * The parts that an update to another kit version turns on, without those the user turns on in this run.
 * None without a lock, or with `--restore`, which moves no version.
 */
export function newModules(run: UpdateRun, planned: UpdatePlanned): ModuleNews[] {
  const { previousLock, from, modules } = planned;
  if (previousLock === undefined || from === run.kit.version || run.flags.restore !== undefined) return [];
  const known = new Set([...previousLock.modules, ...(run.choice?.ids ?? [])]);
  return partsOf(run.session.catalog)
    .map(({ manifest: { id, description } }) => ({ id, description }))
    .filter(({ id }) => modules.includes(id) && !known.has(id));
}

/** What the plan says above itself of {@link newModules}, and how to turn one off. */
export function newModuleLines(run: UpdateRun, planned: UpdatePlanned): string[] {
  const news = newModules(run, planned);
  if (news.length === 0) return [];
  return [
    '',
    'New with this update:',
    ...news.map(({ id, description }) => escapeUnprintable(`  ${id}: ${description}`)),
    `Turn one off with: ${npxLine('parts', 'off', '<id>')}`,
  ];
}

/** The modules of a `parts on` that the resolver leaves out, so that they stay off, each with its reason. */
export function stayingOff(
  { choice }: Pick<UpdateRun, 'choice'>,
  { dropped }: Pick<UpdatePlanned, 'dropped'>,
): DroppedModule[] {
  return choice?.isOn === true ? dropped.filter(({ id }) => choice.ids.includes(id)) : [];
}

/** That a module stays off and why; `when` stands behind the word off. */
export function staysOff({ id, reason }: DroppedModule, when = ''): string {
  return escapeUnprintable(`${id} stays off${when}: it ${reason}.`);
}

/** What a choice is good for while its module stays off. */
export function choiceSaved(choice: ModuleChoice | undefined): Said {
  const command = npxLine('parts', 'off', choice?.ids[0] ?? '');
  const text =
    'Your choice is saved: once the project has that, the next update turns it on. ' +
    `To keep it off, run ${command}.`;
  return { text, run: [command] };
}
