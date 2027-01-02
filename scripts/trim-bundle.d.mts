import type { Rolldown } from 'tsdown';

/** Leaves the half of marked that turns tokens into HTML out of a bundle. */
export declare function onlyMarkedLexer(): Rolldown.Plugin;

/** Leaves the brand fields out of a hook that the hook never names. */
export declare function onlyReadBrandFields(): Rolldown.Plugin;

/** Empties the descriptions of schema fields, which only the files in `schema/` need. */
export declare function noSchemaDescriptions(): Rolldown.Plugin;
