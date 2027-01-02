import type { NamedDifference, NumberRow } from './result-file.mjs';
import type { RoundTrip } from './round-trip.mjs';

/** The round trips of some projects; `on` names their kind, as in "public projects". */
export interface Trips {
  readonly on: string;
  readonly trips: readonly {
    readonly project: string;
    readonly trip?: RoundTrip;
    /** Why this project could not be measured. */
    readonly problem?: string;
  }[];
}

/** The round trip on this repository's example projects. */
export declare function exampleTrips(): Promise<Trips>;

/** The round trip on a copy of one project of the person who measures. */
export declare function ownTrip(folder: string): Promise<Trips>;

/**
 * The round trip on every public repository of `scripts/corpus.json`, fetched at its pinned commit.
 * `mirror` is a folder that holds each one fetched before, under its name; without it, each comes from its address.
 */
export declare function publicTrips(report: (line: string) => void, mirror?: string): Promise<Trips>;

/** The sums over all projects that could be measured, as rows of the result file. */
export declare function tripRows(trips: Trips): NumberRow[];

/** Every difference by name, and why a project was not measured. */
export declare function tripDifferences(trips: Trips): NamedDifference[];
