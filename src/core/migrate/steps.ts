import type { FormatStep } from './chain.js';

/**
 * The steps of the project config, the first from version 1 to 2; `CONFIG_VERSION` counts them. Released steps never
 * change. Hooks read the config too, so a hook script the user edited meets the new format with its old code.
 */
export const CONFIG_STEPS: readonly FormatStep[] = [
  // 2 adds `skills`, and only a project that takes them from the plugin moves to it (`configVersionFor`).
  (text: string): string => text,
];

/** The steps of the lock, the first from version 1 to 2; `LOCKFILE_VERSION` counts them. Released steps never change. */
export const LOCK_STEPS: readonly FormatStep[] = [];
