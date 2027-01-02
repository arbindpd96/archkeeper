import type { SessionFolders } from '../numbers/guard-verdicts.mjs';

/** A command that Claude Code gave its tool Bash, and where. */
export interface TypedCommand extends SessionFolders {
  readonly command: string;
  readonly id?: string;
  readonly model?: string;
  readonly commit: string;
  readonly file: string;
}

/** Every Bash command in the text of a session. `unreadable` counts the lines that are no JSON. */
export declare function commandsIn(
  text: string,
  source: { readonly commit: string; readonly file: string },
): { readonly calls: TypedCommand[]; readonly unreadable: number };

/** The calls of several files, each once. */
export declare function withoutDoubles(calls: readonly TypedCommand[]): TypedCommand[];
