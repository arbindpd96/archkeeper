/** A file of the project that is not the same after setup and removal. */
export interface ChangedFile {
  readonly file: string;
  /** Its size in bytes before the setup. */
  readonly before: number;
  /** Its size in bytes after the removal. */
  readonly after: number;
  /** How many of its bytes differ. */
  readonly bytes: number;
}

/** What a setup and a removal did to a copy of one project. */
export interface RoundTrip {
  /** How many files of the project were compared. */
  readonly files: number;
  /** The files the setup added, without the kit's backup. */
  readonly added: readonly string[];
  /** The project's own files that the setup edited. */
  readonly edited: readonly string[];
  /** What a second setup, right after the first, wrote once more. */
  readonly writtenAgain: readonly string[];
  readonly changed: readonly ChangedFile[];
  /** Files that were not there before the setup and are there after the removal, without the kit's backup. */
  readonly left: readonly string[];
  /** How many files the backup holds that the removal keeps on purpose, in a folder that git ignores. */
  readonly backup: number;
  /** Files of the project that are missing after the removal. */
  readonly gone: readonly string[];
}

/** Calls `action` for every item, a few at once, and returns the results in the order of the items. */
export declare function mapSome<Item, Result>(
  items: readonly Item[],
  atOnce: number,
  action: (item: Item) => Promise<Result>,
): Promise<Result[]>;

/** How many bytes differ once what two texts share at their start and at their end is taken away. */
export declare function differingBytes(before: Uint8Array, after: Uint8Array): number;

/**
 * Sets a copy of the project up, removes the kit again and says what then differs. The folder itself is only read.
 * `cli` is what Node.js gets to start the kit, the built one unless given.
 */
export declare function roundTrip(
  folder: string,
  options?: { readonly cli?: readonly string[] },
): Promise<RoundTrip>;
