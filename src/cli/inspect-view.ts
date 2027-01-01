import { lstatSync } from 'node:fs';
import path from 'node:path';
import { STRICT_UTF8 } from '../core/doctor/memory-file.js';
import { INSPECT_LIMITS, type InspectLimits } from '../core/inspect/limits.js';
import type { InspectRead, InspectView, NotCheckedReason, SkippedPlace } from '../core/inspect/view.js';
import { compareText } from '../core/text.js';
import { isInside, realOrUndefined } from '../system/project.js';
import { inspectLookup } from './inspect-lookup.js';
import { entriesBelow, type EntryBudget, skipped, type WalkContext, walkFolders } from './inspect-walk.js';
import { lstatOrUndefined, readFileBytes, stillAt } from './project-files.js';

/** A file that Windows can start as `node`. */
const NODE_PROGRAM = /(?:^|\/)node\.(?:exe|com|bat|cmd)$/i;

type FileText = { readonly text: string } | { readonly problem: NotCheckedReason };

function decoded(bytes: Buffer): FileText {
  try {
    return { text: STRICT_UTF8.decode(bytes) };
  } catch {
    return { problem: 'not-text' };
  }
}

// Reads configuration files until their bytes reach the cap on all of them together.
function cappedReader({ root, limits }: WalkContext): (found: string) => FileText {
  let left = limits.totalBytes;
  return (found) => {
    try {
      // The lookup may hold a name in other letters than the disk does, and `stillAt` compares them.
      const real = realOrUndefined(found);
      if (real === undefined || !isInside(root, real)) return { problem: 'changed' };
      const { size } = lstatSync(real);
      if (size > limits.fileBytes) return { problem: 'file-too-large' };
      if (size > left) return { problem: 'too-many-bytes' };
      const bytes = readFileBytes(real, size, (opened) => stillAt(real, opened));
      if (bytes === undefined) return { problem: 'changed' };
      left -= bytes.length;
      return decoded(bytes);
    } catch {
      return { problem: 'unreadable' };
    }
  };
}

// By the path asked for, not by the file it leads to: each of many links to one file counts towards the cap.
function readOnce(open: InspectView['read']): InspectView['read'] {
  const kept = new Map<string, InspectRead>();
  return (file) => {
    const answer = kept.get(file) ?? open(file);
    if (answer.kind !== 'absent') kept.set(file, answer);
    return answer;
  };
}

/**
 * The folder at the real path `root` as `inspect` reads it (ADR-0020, R1 to R6): it starts no program, opens no
 * connection, writes nothing and opens only regular files inside `root`, each of them and all together up to a cap.
 * The walk is done once, here.
 */
export function inspectView(root: string, limits: InspectLimits = INSPECT_LIMITS): InspectView {
  const unchecked = new Map<string, SkippedPlace>();
  const skip = (file: string, reason: NotCheckedReason): void => {
    unchecked.set(`${reason} ${file}`, { file, reason });
  };
  const empty = new Set<string>();
  const locate = inspectLookup(root, limits, undefined, empty);
  const context: WalkContext = { root, limits, locate, empty, skip };
  const textAt = cappedReader(context);
  const budget: EntryBudget = { left: limits.entries, over: false };
  const nodePrograms: string[] = [];
  const folders = walkFolders(context, (file) => {
    if (NODE_PROGRAM.test(file)) nodePrograms.push(file);
  });
  const open = (file: string): InspectRead => {
    const found = context.locate(file);
    if (found.kind === 'missing') return { kind: 'absent' };
    if (skipped(context, file, found)) return { kind: 'unchecked' };
    const answer = found.kind === 'file' ? textAt(found.real) : { problem: 'not-a-file' as const };
    if ('text' in answer) return { kind: 'text', text: answer.text };
    skip(file, answer.problem);
    return { kind: 'unchecked' };
  };
  return {
    folders,
    nodePrograms,
    read: readOnce(open),
    kindOf: (file) => {
      const found = context.locate(file);
      if (found.kind === 'missing') return 'absent';
      if (skipped(context, file, found)) return 'unchecked';
      return found.kind === 'folder' ? 'folder' : 'file';
    },
    isPlainFile: (file, size) => {
      const found = context.locate(file);
      if (found.kind !== 'file' || found.real !== path.join(root, file)) return false;
      return lstatOrUndefined(found.real)?.size === size;
    },
    below: (folder, directly) => entriesBelow(context, folder, budget, directly),
    notChecked: () =>
      [...unchecked.values()].sort(
        (left, right) => compareText(left.file, right.file) || compareText(left.reason, right.reason),
      ),
  };
}
