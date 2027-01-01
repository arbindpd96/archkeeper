import type { LineVerdict, VerdictCounts } from './guard-verdicts.mjs';

/** A public repository at a pinned commit, as `scripts/corpus.json` names it. */
export interface PinnedRepository {
  readonly name: string;
  readonly address: string;
  readonly commit: string;
  readonly licence: string;
}

/** The script lines of each repository, sorted, without exact doubles inside one repository. */
export interface EverydayList {
  readonly repositories: readonly (PinnedRepository & {
    readonly manifests: number;
    readonly unreadable: number;
    readonly lines: readonly string[];
  })[];
}

/** Draws the list from fetched repositories; throws when one is not at its pinned commit. */
export declare function extractList(folder: string, repositories: readonly PinnedRepository[]): EverydayList;

/** Reads the stored list. */
export declare function storedList(): EverydayList;

/** Judges every line of a list, by default the stored one, with a kit, by default this checkout's build. */
export declare function everyday(options?: { readonly kit?: string; readonly list?: EverydayList }): Promise<{
  /** `repositories` counts those that have script lines. */
  readonly counts: VerdictCounts & { readonly repositories: number };
  readonly lines: readonly { readonly name: string; readonly line: string; readonly verdict: LineVerdict }[];
}>;
