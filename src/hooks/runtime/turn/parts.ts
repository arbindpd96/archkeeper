import { BRAND } from '../../../core/brand.js';
import { ownStopHook, whyLeftOut } from '../../../core/own-stop-hook.js';
import { isRecord, isStringList } from '../../../core/text.js';
import { readProjectFile } from '../../../system/project.js';

const MAX_LOCK_BYTES = 1_000_000;
/** The project's lock, which names the modules that are installed. */
export const LOCK = `${BRAND.stateDir}/lock.json`;

// The lock still has a part's own Stop hook after setup without update, or when its user changed or removed that hook.
// Then this hook keeps quiet for it: else both would speak, or one that its user took out would be back.
function speaksFor(lock: Readonly<Record<string, unknown>>): (module: string) => boolean {
  const entries = isRecord(lock.json) ? Object.values(lock.json).filter(isRecord) : [];
  const removed = Array.isArray(lock.removed) ? lock.removed.filter(isRecord) : [];
  const isOwned = (key: string): boolean => entries.some((keys) => Object.hasOwn(keys, key));
  return (module) => {
    const hook = ownStopHook(module, BRAND);
    return hook === undefined || whyLeftOut(hook, isOwned, removed) === undefined;
  };
}

/** The modules this hook speaks for, or undefined when the lock cannot be read. A part that is not among them is off. */
export function lockedModules(projectDir: string): readonly string[] | undefined {
  const read = readProjectFile(projectDir, LOCK, MAX_LOCK_BYTES);
  try {
    const lock: unknown = JSON.parse('text' in read ? read.text : '');
    return isRecord(lock) && isStringList(lock.modules) ? lock.modules.filter(speaksFor(lock)) : undefined;
  } catch {
    return undefined;
  }
}
