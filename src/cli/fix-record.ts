import * as z from 'zod/mini';
import type { Brand } from '../core/brand.js';
import { ApplyError } from '../core/errors.js';
import { HASH } from '../core/hash.js';
import { checkSchema } from '../core/issues.js';
import { parseJson } from '../core/json.js';
import { reasonOf } from './apply-transaction.js';
import { removeFile, writeAtomically } from './atomic-files.js';
import { fixFolder, PRIVATE_FILE } from './backup.js';
import { madeHere, RUN_ID } from './backup-prune.js';
import { textOf } from './fix-store.js';
import { confinedPath, lstatOrUndefined } from './project-files.js';

const SOURCE = 'the record of the last fix';
const RUN_VERSION = 1;
const RECORD_BYTES = 1_048_576;

const hash = z.string().check(z.regex(HASH));
const recordSchema = z.strictObject({
  runVersion: z.literal(RUN_VERSION),
  run: z.string().check(z.regex(RUN_ID)),
  files: z.record(z.string(), z.strictObject({ before: hash, after: hash })),
});

/** A run of `fix`: the ID of its backup, and the sha256 of each file's exact bytes before and after it. */
export type FixRecord = Omit<z.output<typeof recordSchema>, 'runVersion'>;

function recordPath(brand: Brand): string {
  return `${fixFolder(brand)}/last-run.json`;
}

/** Records a run of `fix`, in place of the one before it. */
export function recordRun(rootReal: string, brand: Brand, record: FixRecord): void {
  const text = `${JSON.stringify({ runVersion: RUN_VERSION, ...record }, null, 2)}\n`;
  writeAtomically(confinedPath(rootReal, recordPath(brand), SOURCE), text, PRIVATE_FILE);
}

function refuse(brand: Brand, problem: string): never {
  throw new ApplyError({
    file: recordPath(brand),
    location: '',
    problem: `${problem}, so nothing was changed`,
    hint: 'restore the files from git or a backup of your own instead',
  });
}

/** The last run of `fix`, or undefined where there is none; a record this machine's kit did not write is refused. */
export function lastRun(rootReal: string, brand: Brand): FixRecord | undefined {
  const absolute = confinedPath(rootReal, recordPath(brand), SOURCE);
  if (lstatOrUndefined(absolute) === undefined) return undefined;
  const json = parseJson(textOf(absolute, RECORD_BYTES) ?? '');
  const read = json.ok ? checkSchema(recordSchema, json.value, 'the record') : json;
  if (!read.ok) return refuse(brand, 'is not a record of a run that this version can read');
  const { run, files } = read.data;
  // Git gives a file it checks out another date, and mostly another mode.
  return madeHere(absolute, run)
    ? { run, files }
    : refuse(brand, 'was not written by the kit on this machine');
}

/** When a run of `fix` was, from the ID of its backup, such as "2026-12-29 20:24 UTC". */
export function runTime(run: string): string {
  const [, year = '', month = '', day = '', hours = '', minutes = ''] = RUN_ID.exec(run) ?? [];
  return `${year}-${month}-${day} ${hours}:${minutes} UTC`;
}

/** Deletes the record, before a new run writes its files or once its own run is taken back; says if there was one. */
export function forgetRun(rootReal: string, brand: Brand): boolean {
  const absolute = confinedPath(rootReal, recordPath(brand), SOURCE);
  if (lstatOrUndefined(absolute) === undefined) return false;
  try {
    removeFile(absolute);
    return true;
  } catch (error) {
    throw new ApplyError({
      file: recordPath(brand),
      location: '',
      problem: `could not be deleted: ${reasonOf(error)}`,
      hint: 'delete the file yourself, then run again',
    });
  }
}
