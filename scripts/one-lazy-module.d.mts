import type { Rolldown } from 'tsdown';

/** Makes one module of all that an entry of these names, file names without their ending, imports dynamically. */
export declare function oneLazyModule(...names: string[]): Rolldown.Plugin;
