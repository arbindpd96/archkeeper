import { escapeUnprintable } from '../core/text.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

/** A module and what it does, in the one line its manifest has. */
export interface ModuleNews {
  readonly id: string;
  readonly description: string;
}

/**
 * The modules an update to another kit version turns on: those the lock does not name, but for the ones the user is
 * turning on with this very run. None without a lock, or with `--restore`, which moves no version.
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
    `Turn one off with: npx ${run.brand.npmName} modules disable <id>`,
  ];
}

/** The last lines of a `modules enable` whose module the resolver leaves out: that it stays off, why and until when. */
export function staysOffLines({ choice, flags, brand }: UpdateRun, { dropped }: UpdatePlanned): string[] {
  if (choice?.isOn !== true) return [];
  const off = dropped.filter(({ id }) => choice.ids.includes(id));
  if (off.length === 0) return [];
  const kept =
    'The config keeps your choice, so the first update that finds what it needs turns it on. ' +
    `To keep it off, run npx ${brand.npmName} modules disable ${choice.ids[0] ?? ''}.`;
  return [
    '',
    ...off.map(({ id, reason }) => escapeUnprintable(`${id} stays off: ${reason}.`)),
    ...(flags.dryRun === true ? [] : [kept]),
  ];
}
