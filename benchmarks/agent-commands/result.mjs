import { readFileSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';

const COUNTS = ['passes', 'asks', 'refused', 'fixedRule'];

function problemWith({ version, ...kit }, commands) {
  const counts = COUNTS.map((name) => kit[name]);
  if (counts.every((count) => count === null)) return undefined;
  const complete = counts.every((count) => Number.isInteger(count) && count >= 0);
  if (!complete) return `${version} needs all its counts`;
  if (kit.fixedRule > kit.refused) return `${version} has more commands refused by a rule than refused`;
  const sum = kit.passes + kit.asks + kit.refused;
  return sum === commands ? undefined : `the answers of ${version} add up to ${sum}, not to ${commands}`;
}

/** Reads the result file. Its counts are `null` until the list is counted; counts that do not add up throw. */
export function readTypedResult(file) {
  const result = JSON.parse(readFileSync(file, 'utf8'));
  const problem = result.kits.map((kit) => problemWith(kit, result.list.commands)).find(Boolean);
  if (problem !== undefined) throw new Error(`${file}: ${problem}`);
  return result;
}

/** Writes the result file in this repository's format. */
export async function writeTypedResult(file, result) {
  const style = await resolveConfig(file);
  writeFileSync(file, await format(JSON.stringify(result), { ...style, parser: 'json' }));
}

/** Says why a list may not be counted now, before any command is judged, or nothing when it may. */
export function whyNotCount({ date, list, kits }, { sha256, versions, write }) {
  const isSecond = sha256 === list.sha256;
  if (!write) {
    const early = isSecond && date === null;
    return early ? 'this is the second list, which is counted once: name --write to do it' : undefined;
  }
  if (date !== null) return `result.json holds the count of ${date}, and that one stays`;
  if (!isSecond) return 'only the second list counts for result.json';
  const wanted = kits.map(({ version }) => version).join(' and ');
  const given = versions.join(' and ');
  return given === wanted ? undefined : `result.json is for ${wanted}, not for ${given}`;
}
