/**
 * Each preset's SessionStart cap in characters, as `modules/presets.json` sets it (ADR-0015, ADR-0017).
 * A hook bundle cannot read that file, so a test keeps the two equal.
 */
export const SESSION_START_CAPS = { small: 1200, medium: 3000, full: 4000 } as const;
/** The presets whose context ends with the architecture Overview: those with the architecture-map module. */
export const OVERVIEW_PRESETS: readonly string[] = ['medium', 'full'];
