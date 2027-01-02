import type { TypedCommand } from './commands.mjs';

/** A different command of a project, and how often it was typed there. */
export interface PooledCommand extends TypedCommand {
  readonly repo: string;
  readonly times: number;
}

/** The different commands of one project, in the order in which they are drawn. */
export interface ProjectPool {
  readonly repo: string;
  readonly commands: readonly PooledCommand[];
}

/** The SHA-256 of a text or of bytes, in hexadecimal. */
export declare function sha256(data: string | Uint8Array): string;

/** Puts items in the order of the SHA-256 of a text about each. */
export declare function bySha256<Item>(items: readonly Item[], textOf: (item: Item) => string): Item[];

/** The different commands of each project, by name of the project. */
export declare function poolOf(
  projects: readonly { readonly repo: string; readonly calls: readonly TypedCommand[] }[],
): ProjectPool[];

/** How many each project gives of `wanted`, by how many it has. */
export declare function sharesOf(sizes: readonly number[], wanted: number): number[];

/** Draws a list from a pool, without the commands whose SHA-256 is in `without`. */
export declare function drawList(
  pool: readonly ProjectPool[],
  options: { readonly size: number; readonly without?: ReadonlySet<string> },
): PooledCommand[];

/** A list as the text whose SHA-256 is published. */
export declare function listText(list: readonly PooledCommand[]): string;

/** All commands of a pool as the text whose SHA-256 is published. */
export declare function poolText(pool: readonly ProjectPool[]): string;
