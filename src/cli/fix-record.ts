import type { Brand } from '../core/brand.js';
import { exactHash } from '../core/hash.js';
import { writeAtomically } from './atomic-files.js';
import { fixFolder, PRIVATE_FILE } from './backup.js';
import { confinedPath } from './project-files.js';

const RUN_VERSION = 1;

/** The project path of the record of the last `fix` run, which `fix --undo` takes back. */
export function runRecordPath(brand: Brand): string {
  return `${fixFolder(brand)}/last-run.json`;
}

/** Records a run of `fix`: its backup folder and the sha256 of the exact bytes it left in each file. */
export function recordRun(
  rootReal: string,
  brand: Brand,
  backup: string,
  writes: ReadonlyMap<string, string>,
): void {
  const files = Object.fromEntries([...writes].map(([file, text]) => [file, exactHash(text)]));
  const text = `${JSON.stringify({ runVersion: RUN_VERSION, backup, files }, null, 2)}\n`;
  const absolute = confinedPath(rootReal, runRecordPath(brand), 'the record of the last fix');
  writeAtomically(absolute, text, PRIVATE_FILE);
}
