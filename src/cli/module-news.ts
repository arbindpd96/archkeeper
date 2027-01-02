import { npxLine } from '../core/command-words.js';
import { escapeUnprintable } from '../core/text.js';
import type { ModuleChoice, UpdatePlanned, UpdateRun } from './update-run.js';

/** A module and what it does, in the one line its manifest has. */
interface ModuleNews {
  readonly id: string;
  readonly description: string;
}

/**
 * The modules that an update to another kit version turns on, without those the user turns on in this run.
 * None without a lock, or with `--restore`, which moves no version.
 */
export function newModules(run: UpdateRun, planned: UpdatePlanned): ModuleNews[] {
  const { previousLock, from, modules } = planned;
  if (previousLock === undefined || from === run.kit.version || run.flags.restore !== undefined) return [];
  const known = new Set([...previousLock.modules, ...(run.choice?.ids ?? [])]);
  return modules
    .filter((id) => !known.has(id))
    .map((id) => ({
      id,
      description: run.session.catalog.modules.get(id)?.manifest.description ?? '',
    }));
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

/** The command that keeps the chosen module off for good. */
export function keepsOff(choice: ModuleChoice | undefined): string {
  return npxLine('parts', 'off', choice?.ids[0] ?? '');
}

/** The last lines of a `parts on` whose module the resolver leaves out: that it stays off, why and until when. */
export function staysOffLines({ choice, flags }: UpdateRun, { dropped }: UpdatePlanned): string[] {
  if (choice?.isOn !== true) return [];
  const off = dropped.filter(({ id }) => choice.ids.includes(id));
  if (off.length === 0) return [];
  const kept =
    'Your choice is saved: once the project has that, the next update turns it on. ' +
    `To keep it off, run ${keepsOff(choice)}.`;
  return [
    '',
    ...off.map(({ id, reason }) => escapeUnprintable(`${id} stays off: it ${reason}.`)),
    ...(flags.dryRun === true ? [] : [kept]),
  ];
}
