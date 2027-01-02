/** Where a command sits: the id of its pipeline and its stage there, 0 for the first command. */
export interface PipePosition {
  readonly pipeline: number;
  readonly stage: number;
}

/** One shell word: its text without quotes, substitutions kept as source, and what the shell does with it. */
export interface Word {
  text: string;
  quoted: boolean;
  /** Part of it stands outside `'…'` and `"…"`, or an expansion put it there. */
  bare: boolean;
  /** The indexes of its unquoted brace syntax. */
  braces: number[];
  /** It holds an unquoted expansion, which the shell splits at run time. */
  splits: boolean;
  /** It holds any expansion or substitution, quoted or not. */
  expands: boolean;
  /** Its expansions are names whose values its line surely gives, so it is one word (see known-values.ts). */
  known?: boolean;
}

/** One simple command as the tokenizer reads it, before wrappers and braces are resolved. */
export interface RawCommand {
  words: Word[];
  /** Redirect targets. */
  redirects: string[];
  /** The targets of redirects that write: `>`, `>>`, `>|`, `>&`, `&>`, `&>>` and `<>`. */
  outputs: string[];
  /** Here-document and here-string bodies. */
  heredocs: string[];
  /** Commands that substitutions in its words run. */
  subs: RawCommand[];
  /** Its own pipeline position, then one for each enclosing group or substitution. */
  pipes: PipePosition[];
  /** A function name (`f() …` or `function f …`) rather than a command that runs. */
  definesFunction: boolean;
  /** The word a `case` statement compares, which runs nothing. */
  caseSubject: boolean;
  /** The function whose body it is written in, or ''. */
  owner: string;
  /** It runs for certain, in the line's own shell and before whatever follows. */
  sure: boolean;
}
