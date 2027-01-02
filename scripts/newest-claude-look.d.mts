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
  readonly problem: string | undefined;
  readonly answers: readonly {
    readonly event: string;
    readonly exitCode: number;
    readonly output: string;
    readonly stderr: string;
  }[];
}

/** Starts Claude Code once in a project, signed out, with an empty folder as its home. */
export function lookAt(start: {
  readonly command: readonly [string, ...string[]];
  readonly project: string;
  readonly work: string;
}): Seen;

/** What is broken for the kit, and what is only different from the recorded file. */
export function judge(
  seen: Seen,
  recorded: Recorded,
  settings: { readonly hooks?: Readonly<Record<string, readonly { readonly matcher?: string }[]>> },
): { readonly broken: readonly string[]; readonly different: readonly string[] };
