/** What is known of one version of Claude Code, as `scripts/claude-code-seen.json` holds it. */
export interface Recorded {
  readonly version: string;
  readonly init: readonly string[];
  readonly tools: readonly string[];
  readonly hooks: Readonly<Record<string, readonly string[]>>;
}

/** What one start showed. Without an init line there is no version. */
export interface Seen extends Omit<Recorded, 'version'> {
  readonly version: string | undefined;
  readonly problem: string;
  /** What Claude Code calls `apiKeySource`: `none` when nobody is signed in. */
  readonly signIn: string | undefined;
  readonly answers: readonly {
    readonly event: string;
    readonly exitCode: number;
    readonly output: string;
    readonly stderr: string;
  }[];
  /** The lines of the debug file that name a skipped entry of the project's settings. */
  readonly skipped: readonly string[];
  /** Whether it named the made-up event as skipped, and so would name one of the kit's. */
  readonly namesSkipped: boolean;
  /** Only when it never started beside the kit: whether it started in an empty project. */
  readonly startsAlone?: boolean;
}

/** What to start, where, and an empty folder for the homes. */
export interface Start {
  readonly command: readonly [string, ...string[]];
  readonly project: string;
  readonly work: string;
}

/** Starts Claude Code once in a project, signed out, with an empty folder as its home. */
export function lookAt(start: Start): Seen;

/** Starts it up to three times, and then once in an empty project. */
export function lookPatiently(start: Start): Seen;

/** What is broken for the kit, what could not be looked at, and what is only different from the recorded file. */
export function judge(
  seen: Seen,
  recorded: Recorded,
  settings: { readonly hooks?: Readonly<Record<string, readonly { readonly matcher?: string }[]>> },
): {
  readonly broken: readonly string[];
  readonly unsure: readonly string[];
  readonly different: readonly string[];
};
