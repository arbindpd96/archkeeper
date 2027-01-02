/** What is wrong where, and the fix: the location is a JSON path such as `hooks[0].event`, or a line. */
export interface Finding {
  readonly location: string;
  readonly problem: string;
  readonly hint: string;
}

/** A finding together with the file it is in. */
export interface ProblemReport extends Finding {
  readonly file: string;
  /** The commands that the hint names, each whole as it is typed, so that a screen gives it a line of its own. */
  readonly run?: readonly string[];
}

/** The way out of a problem: the sentence, and the commands in it. */
export type WayOut = Pick<ProblemReport, 'hint' | 'run'>;

/** What is wrong and where, in one line. */
export function problemLine({ file, location, problem }: Omit<ProblemReport, 'hint'>): string {
  return `${location === '' ? file : `${file}: ${location}`}: ${problem}`;
}

/** Base of every error the kit raises on purpose: its message is the {@link problemLine} and a `Try:` line. */
export class ArchkeeperError extends Error {
  override readonly name: string = 'ArchkeeperError';
  readonly file: string;
  readonly location: string;
  readonly problem: string;
  readonly hint: string;
  readonly run: readonly string[];

  constructor({ file, location, problem, hint, run = [] }: ProblemReport) {
    super(`${problemLine({ file, location, problem })}\nTry: ${hint}`);
    this.file = file;
    this.location = location;
    this.problem = problem;
    this.hint = hint;
    this.run = run;
  }
}

/** A JSON file of the kit, such as a module manifest, that is malformed or breaks its contract. */
export class ManifestError extends ArchkeeperError {
  override readonly name = 'ManifestError';
}

/** A project config that is not valid JSON or holds a value the kit cannot use. */
export class ConfigError extends ArchkeeperError {
  override readonly name = 'ConfigError';
}

/** A module set that cannot be resolved: a missing dependency, a cycle or a conflict. */
export class ResolveError extends ArchkeeperError {
  override readonly name = 'ResolveError';
  /** The path that led to the problem, such as `preset medium`, `knowledge`, `base`. */
  readonly chain: readonly string[];

  constructor(report: ProblemReport & { readonly chain: readonly string[] }) {
    super(report);
    this.chain = report.chain;
  }
}

/** A template, path or output the renderer cannot produce. */
export class RenderError extends ArchkeeperError {
  override readonly name = 'RenderError';
}

/** A file the kit cannot merge into without risking a user byte, such as broken markers or malformed JSON. */
export class MergeError extends ArchkeeperError {
  override readonly name = 'MergeError';
}

/** A write or delete target the kit refuses: outside the project, inside `.git`, or unsafe on some OS. */
export class PathSafetyError extends ArchkeeperError {
  override readonly name = 'PathSafetyError';
}

/** A lock or base blob the kit cannot use: invalid, or written by a newer kit. */
export class LockError extends ArchkeeperError {
  override readonly name = 'LockError';
}

/** A file the kit could not read while planning, or change while applying, with nothing left half written. */
export class ApplyError extends ArchkeeperError {
  override readonly name = 'ApplyError';
}

/** A flag, a missing answer or a target folder that a command cannot work with. */
export class UsageError extends ArchkeeperError {
  override readonly name = 'UsageError';
}
