import path from 'node:path';
import { conflictAround } from '../core/doctor/conflict-checks.js';
import { shown } from '../core/doctor/fix-text.js';
import type { Found } from '../core/doctor/install.js';
import { ApplyError, ArchkeeperError, PathSafetyError } from '../core/errors.js';
import { toLf } from '../core/text.js';
import { isInside } from '../hooks/runtime/project.js';

/** Whether an error is the system's own, such as a folder this user may not read, not a defect in the kit. */
export function isSystemError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'syscall' in error && 'code' in error;
}

/** INS-03: something wrong with the lock, the config or a file of the kit that stops doctor from comparing them. */
export function lockFinding(file: string, severity: Found['severity'], problem: string, fix: string): Found {
  const why = 'until then doctor cannot check the kit’s files and hooks.';
  return { id: 'INS-03', severity, file, line: null, problem, why, fix };
}

/** The errors of planning speak of an update that would write; doctor only reads. */
function readingWords(problem: string): string {
  return problem
    .replace('is refused as a write or delete target: it', 'this path')
    .replace(/[,;] (?:so )?the kit wrote nothing/, '');
}

function systemFailure(error: NodeJS.ErrnoException, rootReal: string, lockFile: string): Found {
  const at = error.path !== undefined && isInside(rootReal, error.path) ? error.path : undefined;
  const file = at === undefined ? lockFile : path.relative(rootReal, at).split(path.sep).join('/');
  const problem = `this could not be read (${error.code ?? 'unknown error'}).`;
  return lockFinding(file, 'error', problem, 'make it and what is in it readable to you.');
}

/**
 * INS-03 for an error that ended the comparison: one the kit raised, in doctor's words, or the system's for a path of
 * the project, `lockFile` where it names none. Throws any other, which is a defect.
 */
export function failure(error: unknown, rootReal: string, lockFile: string): Found {
  if (isSystemError(error)) return systemFailure(error, rootReal, lockFile);
  if (!(error instanceof ArchkeeperError)) throw error;
  return kitFailure(error);
}

/** The finding, with the git conflict as what to fix where its line is in one, since the conflict caused it. */
export function namingConflict(found: Found, read: (file: string) => string | undefined): Found {
  if (found.line === null) return found;
  const first = conflictAround(toLf(read(found.file) ?? ''), found.line);
  if (first === undefined) return found;
  const fix = `resolve the git conflict that starts on line ${String(first)}, keep one copy of what both sides hold, and run again.`;
  return { ...found, fix };
}

function kitFailure(error: ArchkeeperError): Found {
  const { file, location, hint, message } = error;
  const start = `${file}: ${location === '' ? '' : `${location}: `}`.length;
  const problem = shown(readingWords(message.slice(start, message.indexOf('\nTry: '))));
  const line = /^line (\d+)/.exec(location)?.[1];
  // A path or read error says in its location what update wanted the path for.
  const isPlace = !(error instanceof PathSafetyError || error instanceof ApplyError);
  const where = location === '' || line !== undefined || !isPlace ? '' : `${shown(location)} `;
  const plain = file.startsWith('"') ? (JSON.parse(file) as string) : file;
  const found = lockFinding(plain, 'error', `${where}${problem}.`, `${shown(readingWords(hint))}.`);
  return { ...found, line: line === undefined ? null : Number(line) };
}
