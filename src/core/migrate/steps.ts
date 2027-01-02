import type { FormatStep } from './chain.js';

/**
 * The steps of the project config, the first from version 1 to 2; `CONFIG_VERSION` counts them.
 * Released steps never change. Hooks read the config too, and one the user edited meets a new format with old code.
 */
export const CONFIG_STEPS: readonly FormatStep[] = [
  // 2 added `skills` for projects that took them from the plugin. No project moves to it any more (ADR-0024).
  (text: string): string => text,
];

/** The steps of the lock, the first from version 1 to 2; `LOCKFILE_VERSION` counts them. Released steps never change. */
export const LOCK_STEPS: readonly FormatStep[] = [];
