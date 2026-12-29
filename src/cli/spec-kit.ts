import path from 'node:path';
import { isInside, realOrUndefined } from '../hooks/runtime/project.js';
import {
  type ProgramFailure,
  type ProgramResult,
  startProgram,
  textLines,
  trustedProgram,
} from './compose-program.js';
import { outerRepository } from './doctor-repository.js';
import { lstatOrUndefined } from './project-files.js';
import { unsafeForSpecKit } from './spec-kit-links.js';

/** What `specify init` runs with, fixed here: test/spec-kit.test.ts holds it equal to the command init shows. */
const SET_UP = ['init', '--here', '--integration', 'claude'] as const;
const FORCE = '--force';
/** The first cell of a row in the options table of `--help`; the examples there name flags too, but not first. */
const OPTION_ROW = /^\*?\s*(--[a-z][a-z-]*)/;
/** The line that says what went wrong, which Spec Kit follows with advice. */
const ERROR_LINE = /\berror:|not found|failed/i;
/** Variables that make Python import modules from a folder they name, such as the project's own with `PYTHONPATH=.`. */
const PYTHON_FOLDERS = ['PYTHONPATH', 'PYTHONHOME', 'PYTHONSTARTUP'];
/** Variables that name a file or folder uv takes its settings or its Python from. */
const UV_PLACES = ['UV_PYTHON', 'UV_CONFIG_FILE', 'UV_WORKING_DIR', 'UV_PROJECT', 'VIRTUAL_ENV'];

/** How long each step may take, in milliseconds. */
export interface SpecKitLimits {
  /** Downloads the package, its dependencies and, on a machine without one, Python. */
  readonly install: number;
  /** Copies files that the package brings, without the network. */
  readonly setUp: number;
  /** Answers a question about itself; the first start of a Python program is slow. */
  readonly ask: number;
}

const LIMITS: SpecKitLimits = { install: 240_000, setUp: 120_000, ask: 60_000 };

/** Why Spec Kit is not set up. */
export interface SetUpProblem {
  readonly reason: string;
  /** It stopped because it wants `--force`, which this version has. */
  readonly refused: boolean;
  /** `specify init` itself ran, so it may have left files. */
  readonly ran: boolean;
}

/** What init asks of Spec Kit for one project, injected so that no test starts the real `uv` or `specify`. */
export interface SpecKit {
  /** Whether the project has a `.specify`, of any kind; starts nothing. */
  readonly isSetUp: () => boolean;
  /** Why Spec Kit may not write in the project, such as a link it would write through; starts nothing. */
  readonly unsafe: () => string | undefined;
  /** Whether PATH holds a `uv` outside the project; starts nothing. */
  readonly hasUv: () => boolean;
  /** Installs the pinned `specify` for the user: undefined when it worked, else why it did not, as one line. */
  readonly installCli: (version: string) => string | undefined;
  /** Runs `specify init` in the project, with `--force` only when told to: undefined when it worked. */
  readonly setUp: (force: boolean) => SetUpProblem | undefined;
}

function isFailure(result: ProgramResult): result is ProgramFailure {
  return 'kind' in result;
}

function flagsIn(help: string): Set<string> {
  return new Set(textLines(help).flatMap((line) => OPTION_ROW.exec(line)?.[1] ?? []));
}

function missingFlag(args: readonly string[], known: ReadonlySet<string>): string | undefined {
  const missing = args.find((arg) => arg.startsWith('--') && !known.has(arg));
  return missing === undefined ? undefined : `this version of specify init has no ${missing}`;
}

function asksForForce({ kind, output }: ProgramFailure): boolean {
  return kind === 'failed' && output.includes(FORCE);
}

function setUpReason({ kind, reason, output }: ProgramFailure): string {
  if (kind !== 'failed') return reason;
  const line = textLines(output).find((text) => ERROR_LINE.test(text));
  // Spec Kit asks its question before it finds no input, and the error follows on the same line.
  return line?.replace(/^.*?\berror:\s*/i, '').slice(0, 200) ?? reason;
}

function setUpFailure(failure: ProgramFailure, mayForce: boolean): SetUpProblem {
  const ran = failure.kind === 'failed' || failure.kind === 'unfinished';
  return { reason: setUpReason(failure), refused: mayForce && asksForForce(failure), ran };
}

function pythonEnv(): NodeJS.ProcessEnv {
  // Python on Windows cannot print Spec Kit's banner to a pipe in the system's code page, and a narrow window cuts
  // the names of the options in its help.
  return {
    ...Object.fromEntries(PYTHON_FOLDERS.map((name) => [name, undefined])),
    PYTHONUTF8: '1',
    COLUMNS: '200',
  };
}

// A tool such as direnv can set these from the project's own files. One that leads into the project would let it choose
// uv's settings or the Python that uv starts; any other is the user's own choice and stays.
function uvEnv(rootReal: string, home: string): NodeJS.ProcessEnv {
  const repository = outerRepository(rootReal) ?? rootReal;
  const leadsIn = (name: string): boolean => {
    const value = process.env[name] ?? '';
    const named = path.resolve(home, value);
    return value !== '' && [named, realOrUndefined(named) ?? named].some((one) => isInside(repository, one));
  };
  return Object.fromEntries(UV_PLACES.filter(leadsIn).map((name) => [name, undefined]));
}

/**
 * Spec Kit for one project. `uv` runs in the home folder, since it needs nothing of the project. `specify` is taken
 * from the folder where `uv` says it puts programs, not from PATH, where another version may come first. Only
 * `specify init` itself runs in the project, since `--here` means the current folder.
 */
export function specKitFor(rootReal: string, home: string, limits: SpecKitLimits = LIMITS): SpecKit {
  const uv = (args: readonly string[], timeoutMs: number): ProgramResult =>
    startProgram('uv', args, { rootReal, cwd: home, timeoutMs, env: uvEnv(rootReal, home) });

  const setUp = (force: boolean): SetUpProblem | undefined => {
    const problem = (reason: string): SetUpProblem => ({ reason, refused: false, ran: false });
    const folder = uv(['tool', 'dir', '--bin'], limits.ask);
    if (isFailure(folder)) return problem(folder.reason);
    const from = folder.stdout.trim();
    if (from === '') return problem('uv did not say where it puts programs');
    const place = { rootReal, from, env: pythonEnv() };
    const help = startProgram('specify', ['init', '--help'], { ...place, cwd: home, timeoutMs: limits.ask });
    if (isFailure(help)) return problem(help.reason);
    const args = force ? [...SET_UP, FORCE] : SET_UP;
    const known = flagsIn(help.stdout);
    // Looked at again right before each start, since minutes may have passed since the first question.
    const obstacle = missingFlag(args, known) ?? unsafeForSpecKit(rootReal);
    if (obstacle !== undefined) return problem(obstacle);
    const result = startProgram('specify', args, { ...place, cwd: rootReal, timeoutMs: limits.setUp });
    if (!isFailure(result)) return undefined;
    return setUpFailure(result, !force && known.has(FORCE));
  };

  return {
    isSetUp: () => lstatOrUndefined(path.join(rootReal, '.specify')) !== undefined,
    unsafe: () => unsafeForSpecKit(rootReal),
    hasUv: () => trustedProgram('uv', rootReal) !== undefined,
    installCli: (version) => {
      const ran = uv(['tool', 'install', `specify-cli==${version}`], limits.install);
      return isFailure(ran) ? ran.reason : undefined;
    },
    setUp,
  };
}
