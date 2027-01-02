import { BRAND, type Brand } from '../../core/brand.js';
import { formerName } from '../../core/slash-names.js';
import { readProjectFile } from '../../system/project.js';

const MAX_LOCK_BYTES = 1_000_000;

// A pattern also reads a lock that git left with conflict markers. An entry without a hash is a file of the user's.
function isKits(lock: string, name: string): boolean {
  return new RegExp(`"\\.claude/skills/${name}/SKILL\\.md":\\s*\\{[^{}]*"(?:base|pending)":\\s*"`).test(lock);
}

/**
 * The command that runs a kit skill in this project.
 * A skill keeps its old name where the short one is the user's own command. Only the lock knows whose it is.
 * Where the lock knows neither name, both are the user's, and the answer is `none`.
 */
export function skillCommand(
  projectDir: string,
  skill: string,
  brand: Brand = BRAND,
  none = `/${skill}`,
): string {
  const read = readProjectFile(projectDir, `${brand.stateDir}/lock.json`, MAX_LOCK_BYTES);
  if (!('text' in read)) return `/${skill}`;
  const name = [skill, formerName(skill)].find((one) => one !== undefined && isKits(read.text, one));
  return name === undefined ? none : `/${name}`;
}
