import type { Rolldown } from 'tsdown';

/** Leaves the half of marked that turns tokens into HTML out of a bundle. */
export declare function onlyMarkedLexer(): Rolldown.Plugin;

/** Leaves what the kit never reaches in commander out of a bundle. */
export declare function onlyReachedCommander(): Rolldown.Plugin;

/** Leaves the fields of the command table that only the README's checks read out of a bundle. */
export declare function noDemoFields(): Rolldown.Plugin;

/** Keeps a license comment that stands in a bundle several times only once. */
export declare function eachLicenseCommentOnce(): Rolldown.Plugin;

/** Empties the descriptions of schema fields, which only the files in `schema/` need. */
export declare function noSchemaDescriptions(): Rolldown.Plugin;

/** Leaves the pages that prove a language file's facts out of a bundle. */
export declare function noLanguageSources(): Rolldown.Plugin;
