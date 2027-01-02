import type { Rolldown } from 'tsdown';

/** Makes one module of all that the entry `name`, a file name without its ending, imports dynamically. */
export declare function oneLazyModule(name: string): Rolldown.Plugin;
