import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { STRICT_UTF8 } from '../core/doctor/memory-file.js';
import { UsageError } from '../core/errors.js';
import {
  type Draft,
  DRAFT_VERSION,
  PROPOSAL_BYTES,
  readProposal,
  readStoredDraft,
  type StoredDraft,
} from '../core/fix/draft-format.js';
import { crlfToLf } from '../core/fix/fix-blocks.js';
import { compareText, quoted } from '../core/text.js';
import { ensureFolder, removeFile, writeAtomically } from './atomic-files.js';
import { fixFolder, PRIVATE_FILE, PRIVATE_FOLDER, runId } from './backup.js';
import { madeHere, namedTime } from './backup-prune.js';
import { confinedPath, lstatOrUndefined, readFileBytes } from './project-files.js';

const SOURCE = 'the kit folder for drafts';
const DRAFT_FILE = /^(\d{8}T\d{9}Z-[0-9a-f]{8})\.json$/;
// A stored draft holds one draft of a proposal, in JSON that escapes no more than the proposal had to.
const STORED_BYTES = 2 * PROPOSAL_BYTES;
const AHEAD_MS = 1000;

/** The project path of the proposal, the one file an agent writes for `fix propose`. */
function proposalPath(brand: Brand): string {
  return `${fixFolder(brand)}/proposal.json`;
}

function refuse(brand: Brand, problem: string, hint: string, location = ''): never {
  throw new UsageError({ file: proposalPath(brand), location, problem, hint });
}

/** The text of a regular UTF-8 file of at most `maxBytes`, or undefined for anything else. */
export function textOf(absolute: string, maxBytes: number): string | undefined {
  if (lstatOrUndefined(absolute)?.isFile() !== true) return undefined;
  const bytes = readFileBytes(absolute, maxBytes);
  try {
    return bytes && STRICT_UTF8.decode(bytes);
  } catch {
    return undefined;
  }
}

/** Refuses to go on where there is no proposal, before anything is written. */
export function assertProposal(rootReal: string, brand: Brand): void {
  if (lstatOrUndefined(confinedPath(rootReal, proposalPath(brand), SOURCE)) !== undefined) return;
  refuse(
    brand,
    'is not there, so there is nothing to propose',
    'write the drafts there first, then run this again',
  );
}

/** The drafts of the proposal; one that cannot be read as such throws UsageError with the first thing wrong. */
export function proposedDrafts(rootReal: string, brand: Brand): readonly Draft[] {
  const text = textOf(confinedPath(rootReal, proposalPath(brand), SOURCE), PROPOSAL_BYTES);
  if (text === undefined) {
    return refuse(
      brand,
      'is not a regular UTF-8 file of at most 1 MiB',
      'write it again as one, with fewer drafts',
    );
  }
  const read = readProposal(text);
  if (read.ok) return read.data;
  const { location, problem, hint } = read.finding;
  return refuse(brand, problem, hint, location);
}

/** Deletes the proposal once each of its drafts is stored or refused. */
export function removeProposal(rootReal: string, brand: Brand): void {
  removeFile(confinedPath(rootReal, proposalPath(brand), SOURCE));
}

/** What makes two drafts one question: the same lines of the same file, whatever they become. */
export function placeOf({ file, old }: Draft): string {
  return JSON.stringify([file, crlfToLf(old)]);
}

// Each draft of a run takes the next millisecond, so the last run's names may be a little ahead of the clock. A name
// further ahead means the clock was set back; following it could give a name that `madeHere` refuses.
function timeAfter(newest: KeptDraft | undefined): number {
  const now = Date.now();
  const last = namedTime(path.posix.basename(newest?.path ?? '', '.json'));
  return last >= now && last - now < AHEAD_MS ? last + 1 : now;
}

/**
 * Keeps drafts for `fix`, one private file each, named so that they sort in the order given, after those that wait.
 * Each replaces those that wait for the same place, which go last, so that a full disk loses none.
 */
export function storeDrafts(
  rootReal: string,
  brand: Brand,
  drafts: readonly Omit<StoredDraft, 'draftVersion'>[],
): void {
  const places = new Set(drafts.map(placeOf));
  const waiting = keptDrafts(rootReal, brand).filter((kept) => 'draft' in kept);
  const replaced = waiting.filter((kept) => places.has(placeOf(kept.draft)));
  ensureFolder(confinedPath(rootReal, fixFolder(brand), SOURCE), [], PRIVATE_FOLDER);
  const first = timeAfter(waiting.at(-1));
  for (const [index, draft] of drafts.entries()) {
    const name = `${fixFolder(brand)}/${runId(new Date(first + index))}.json`;
    const text = `${JSON.stringify({ draftVersion: DRAFT_VERSION, ...draft }, null, 2)}\n`;
    writeAtomically(confinedPath(rootReal, name, SOURCE), text, PRIVATE_FILE);
  }
  for (const { path: relative } of replaced) removeDraft(rootReal, brand, relative);
}

/** A file in the drafts folder: its project path, and its draft or why it is left alone. */
export type KeptDraft = { readonly path: string } & (
  { readonly draft: StoredDraft } | { readonly problem: string }
);

function keptDraft(rootReal: string, relative: string, id: string): KeptDraft {
  const absolute = confinedPath(rootReal, relative, SOURCE);
  if (!madeHere(absolute, id)) {
    return { path: relative, problem: 'was not stored by the kit on this machine' };
  }
  const text = textOf(absolute, STORED_BYTES);
  if (text === undefined) return { path: relative, problem: 'is not a draft the kit stores' };
  const read = readStoredDraft(text);
  if (read.ok) return { path: relative, draft: read.data };
  const { location, problem } = read.finding;
  return { path: relative, problem: location === '' ? problem : `${location} ${problem}` };
}

/**
 * The drafts waiting for `fix`, oldest first; judge each again, since none is more trusted than a proposal.
 * A repository can bring files into this folder, so only one named, moded and dated as the kit's gives a draft.
 */
export function keptDrafts(rootReal: string, brand: Brand): KeptDraft[] {
  const folder = confinedPath(rootReal, fixFolder(brand), SOURCE);
  if (lstatOrUndefined(folder)?.isDirectory() !== true) return [];
  return readdirSync(folder)
    .sort(compareText)
    .flatMap((name) => {
      const id = DRAFT_FILE.exec(name)?.[1];
      return id === undefined ? [] : [keptDraft(rootReal, `${fixFolder(brand)}/${name}`, id)];
    });
}

/** Deletes a stored draft by its path from {@link keptDrafts}, once it is applied, declined or stale. */
export function removeDraft(rootReal: string, brand: Brand, relative: string): void {
  if (path.posix.dirname(relative) !== fixFolder(brand)) throw new Error(`${quoted(relative)} is no draft`);
  removeFile(confinedPath(rootReal, relative, SOURCE));
}
