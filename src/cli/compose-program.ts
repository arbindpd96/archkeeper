import { stripVTControlCharacters } from 'node:util';
import { quoted } from '../core/text.js';
import { trustedPath } from '../hooks/runtime/git.js';
import { findProgram, runProgram } from '../hooks/runtime/tools.js';
import { outerRepository } from './doctor-repository.js';

const MAX_REASON = 200;
/** Bytes of output, past which a program is stopped; an install that lists each file prints a few MB. */
const MAX_OUTPUT = 64 * 1024 * 1024;
const LINE_BREAK = /[\r\n]+/;
/** The borders of the boxes some tools print their errors in. */
const BOX_EDGES = /^[\s\u2500-\u257F]+|[\s\u2500-\u257F]+$/g;
const HAS_TEXT = /[\p{L}\p{N}]/u;

/**
 * How the offer to install a tool ended: `printed` leaves the commands to the user, after a no or unasked, and
 * `declined` is a no to a later step, once an earlier one had run.
 */
export type InstallOutcome = 'installed' | 'already-installed' | 'failed' | 'declined' | 'printed';

/** Where a program runs, for how long, and what its environment gets besides the user's own. */
export interface ProgramRun {
  readonly rootReal: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly env?: NodeJS.ProcessEnv;
  /** The one folder to take the program from, instead of PATH. */
  readonly from?: string;
}

/** Why a program did not do its work: `unfinished` may have left something running, `unstarted` has not. */
export interface ProgramFailure {
  readonly kind: 'missing' | 'unstarted' | 'unfinished' | 'failed';
  readonly reason: string;
  readonly output: string;
}

/** What a program that ended well printed, or its failure. */
export type ProgramResult = { readonly stdout: string } | ProgramFailure;

/** The lines of a program's output that hold any text, without colours or the borders of a box. */
export function textLines(text: string): string[] {
  return stripVTControlCharacters(text)
    .split(LINE_BREAK)
    .map((line) => line.replace(BOX_EDGES, ''))
    .filter((line) => HAS_TEXT.test(line));
}

function lastLine(text: string): string {
  return (textLines(text).at(-1) ?? '').slice(0, MAX_REASON);
}

/**
 * The absolute path of a program outside the project, the repositories around it and every `node_modules`: on PATH, or
 * in the one folder `from`. Undefined when there is none.
 */
export function trustedProgram(name: string, rootReal: string, from?: string): string | undefined {
  const repository = outerRepository(rootReal) ?? rootReal;
  return findProgram(name, repository, from ?? trustedPath(repository));
}

/**
 * Starts one trusted program with fixed arguments, no shell, no input and a time limit. Its PATH holds no folder of
 * the project. Never throws: a failure gives its reason as one line of at most 200 characters.
 */
export function startProgram(name: string, args: readonly string[], run: ProgramRun): ProgramResult {
  const failure = (kind: ProgramFailure['kind'], reason: string, output = ''): ProgramFailure => ({
    kind,
    reason,
    output,
  });
  const program = trustedProgram(name, run.rootReal, run.from);
  if (program === undefined) {
    const place = run.from === undefined ? 'on PATH' : `in ${quoted(run.from)}`;
    return failure(
      'missing',
      `no ${name} program outside this project was found ${place}`.slice(0, MAX_REASON),
    );
  }
  const PATH = trustedPath(outerRepository(run.rootReal) ?? run.rootReal);
  const env = { ...process.env, PATH, NO_COLOR: '1', ...run.env };
  const { cwd, timeoutMs } = run;
  const ran = runProgram(program, args, { cwd, env, timeoutMs, maxBuffer: MAX_OUTPUT });
  // Only a program that never started has no output at all; one stopped at the limit may leave a download running.
  if (typeof (ran.stdout as unknown) !== 'string') return failure('unstarted', `${name} could not start`);
  if (ran.status === 0) return { stdout: ran.stdout };
  const output = `${ran.stdout}\n${ran.stderr}`;
  if (ran.status === null) {
    return failure(
      'unfinished',
      `${name} did not finish in time, and what it started may still be running`,
      output,
    );
  }
  const reason = lastLine(ran.stderr) || lastLine(ran.stdout);
  return failure('failed', reason || `${name} ended with exit code ${String(ran.status)}`, output);
}
