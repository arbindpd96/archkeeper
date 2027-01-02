/** Characters per token in the estimate ADR-0017 fixes. */
export declare const CHARS_PER_TOKEN: number;

/** The always-on context of a project in characters by part, in total, and in tokens. */
export interface AlwaysOnContext {
  readonly instructions: number;
  readonly rules: number;
  readonly skills: number;
  readonly agents: number;
  readonly sessionStart: number;
  readonly chars: number;
  readonly tokens: number;
}

/**
 * Lists the `@path` imports Claude Code reads in a memory file's text, or none for a file it skips (reference §2.1).
 * Give `bytes`, the size on disk, for a file that may not be UTF-8: its text is longer than the file.
 * Throws for a text that marked cannot lex.
 */
export declare function importsOf(text: string, bytes?: number): string[];

/** Characters that the built session-start at `hook` really says when a session starts in the project at `root`. */
export declare function sessionStartChars(root: string, hook: string): number;

/**
 * Estimates what Claude Code loads in every session of the project at `root`, in characters and tokens (ADR-0017).
 * The SessionStart output counts at its cap, and the plugin's agents only when `agentsFolder` is given.
 */
export declare function alwaysOnContext(
  root: string,
  sessionStartCap: number,
  agentsFolder?: string,
): AlwaysOnContext;
