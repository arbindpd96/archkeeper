import type { Rolldown } from 'tsdown';

/** Leaves the half of marked that turns tokens into HTML out of a bundle. */
export declare function onlyMarkedLexer(): Rolldown.Plugin;

/** Empties the descriptions of schema fields, which only the files in `schema/` need. */
export declare function noSchemaDescriptions(): Rolldown.Plugin;
